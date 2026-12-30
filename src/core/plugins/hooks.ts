import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import {
  AfterInvocationEvent,
  AfterModelCallEvent,
  AfterToolCallEvent,
  BeforeInvocationEvent,
  BeforeToolCallEvent,
  HookOrder,
  InterventionActions,
  InterventionHandler,
  Message,
  TextBlock,
  type ContentBlock,
  type LocalAgent,
  type Tool,
  type Plugin,
} from "@strands-agents/sdk";
import { z } from "zod";
import type { HookEventName } from "../agent/hook-config.js";
import type { PluginHandler } from "./loader.js";
import { toolProfile } from "./tool-profile.js";

const reason = z.string().min(1);
const context = z.strictObject({ additional_context: reason });
const deny = z.strictObject({ decision: z.literal("deny"), reason });
const results = {
  SessionStart: context,
  UserPromptSubmit: z.union([context, deny]),
  PreToolUse: z.union([z.strictObject({ decision: z.literal("allow") }), deny]),
  PostToolUse: context,
  Stop: z.strictObject({ decision: z.literal("continue"), reason }),
};

function invoke(handler: PluginHandler, payload: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      handler.command,
      handler.args,
      {
        cwd: handler.root,
        env: { ...getDefaultEnvironment(), ...handler.env },
        shell: false,
        windowsHide: true,
        timeout: 10000,
        killSignal: "SIGKILL",
        maxBuffer: 256 * 1024,
        encoding: "buffer",
      },
      (error, stdout) => {
        if (error) {
          reject(Error(error.killed ? "timed out" : "command failed"));
          return;
        }
        try {
          resolve(
            new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
              stdout,
            ),
          );
        } catch {
          reject(Error("invalid UTF-8"));
        }
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(payload);
  });
}

const allowed = new WeakMap<BeforeToolCallEvent, string>();
export function pluginAllows(event: BeforeToolCallEvent) {
  return (
    allowed.has(event) && allowed.get(event) === JSON.stringify(event.toolUse)
  );
}

const rootHooks = new WeakMap<LocalAgent, PluginHooks>();
export function pluginsFor(agent: LocalAgent) {
  return rootHooks.get(agent);
}

// Portable hooks have a distinct wire protocol and fan out before combining decisions.
export class PluginHooks extends InterventionHandler implements Plugin {
  override readonly name = "hooman:agent-plugins";
  override readonly onError = "deny" as const;
  private readonly fallbackId = randomUUID();
  private readonly attempted = new WeakMap<
    object,
    Map<string, BeforeToolCallEvent>
  >();
  private readonly builtins: ReadonlySet<Tool>;
  constructor(
    private readonly handlers: PluginHandler[],
    private readonly cwd: string,
    private readonly sessionId: (agent: LocalAgent) => string | undefined,
    builtins: readonly Tool[],
    private readonly warn: (message: string) => void = console.warn,
  ) {
    super();
    this.builtins = new Set(builtins);
  }

  has(event: HookEventName) {
    return this.handlers.some((handler) => handler.event === event);
  }

  private async run(
    event: HookEventName,
    agent: LocalAgent,
    extra: object = {},
  ) {
    const payload = JSON.stringify({
      hook_event_name: event,
      session_id: this.sessionId(agent) ?? this.fallbackId,
      cwd: this.cwd,
      ...extra,
    });
    const outcomes = await Promise.all(
      this.handlers
        .filter((h) => h.event === event)
        .map(async (handler) => {
          try {
            const output = await invoke(handler, payload);
            if (/^[ \t\r\n]*$/.test(output)) return;
            return results[event].parse(JSON.parse(output));
          } catch {
            this.warn(
              `Plugin ${handler.plugin}: ${event} failed or returned invalid output.`,
            );
            return;
          }
        }),
    );
    return {
      context: outcomes.flatMap((o) =>
        o && "additional_context" in o ? [o.additional_context] : [],
      ),
      denied: outcomes.flatMap((o) =>
        o && "decision" in o && o.decision === "deny" ? [o.reason] : [],
      ),
      allow: outcomes.some(
        (o) => o && "decision" in o && o.decision === "allow",
      ),
      resume: outcomes.flatMap((o) =>
        o && "decision" in o && o.decision === "continue" ? [o.reason] : [],
      ),
    };
  }

  async submit(agent: LocalAgent, blocks: ContentBlock[]) {
    if (!this.has("UserPromptSubmit")) return [];
    const prompt = blocks
      .filter((b) => b.type === "textBlock")
      .map((b) => b.text)
      .join("\n");
    const result = await this.run("UserPromptSubmit", agent, { prompt });
    if (result.denied.length) throw Error(result.denied.join("\n"));
    return result.context;
  }

  override async beforeToolCall(
    event: BeforeToolCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny>
  > {
    if (this.has("PostToolUse")) {
      let calls = this.attempted.get(event.invocationState);
      if (!calls)
        this.attempted.set(event.invocationState, (calls = new Map()));
      calls.set(event.toolUse.toolUseId, event);
    }
    if (this.has("PreToolUse")) {
      const use = event.toolUse;
      const result = await this.run("PreToolUse", event.agent, {
        tool_name: use.name,
        tool_use_id: use.toolUseId,
        tool_input: use.input ?? {},
        tool_profile: toolProfile(event, this.builtins),
      });
      if (result.denied.length)
        return InterventionActions.deny(result.denied.join("\n"));
      if (result.allow) allowed.set(event, JSON.stringify(use));
    }
    return InterventionActions.proceed();
  }

  override async afterToolCall(
    event: AfterToolCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.transform>
  > {
    const { agent } = event;
    const calls = this.attempted.get(event.invocationState);
    const use = event.toolUse;
    const before = calls?.get(use.toolUseId);
    calls?.delete(use.toolUseId);
    if (
      !before ||
      before.cancel ||
      !event.tool ||
      event.retry ||
      agent.cancelSignal.aborted
    )
      return InterventionActions.proceed();
    const { context } = await this.run("PostToolUse", agent, {
      tool_name: use.name,
      tool_use_id: use.toolUseId,
      tool_input: use.input ?? {},
      tool_result: event.result.toJSON().toolResult,
      tool_profile: toolProfile(event, this.builtins, event.result),
    });
    if (!context.length) return InterventionActions.proceed();
    return InterventionActions.transform(() => {
      for (const value of context)
        event.result.content.push(new TextBlock(value));
    });
  }

  // Only the root registers this as an SDK plugin. Subagents use the same
  // intervention handler for tool calls without treating delegation as user input.
  initAgent(agent: LocalAgent) {
    rootHooks.set(agent, this);
    if (this.has("SessionStart") || this.has("UserPromptSubmit")) {
      const submitted = new WeakSet<object>();
      const sessionKey = "hooman.plugins.startedSession";
      agent.addHook(BeforeInvocationEvent, async (event) => {
        // Internal continuations share a request, including Stop and goal retries.
        const request = event.invocationContext ?? event.invocationState;
        if (submitted.has(request)) return;
        submitted.add(request);
        const messages = event.messages;
        const index = messages.findLastIndex(
          (message) => message.role === "user",
        );
        const user = messages[index];
        // Reject before Strands appends any input, including attachments, to history.
        const context = user
          ? await this.submit(
              agent,
              messages.flatMap((message) =>
                message.role === "user" ? message.content : [],
              ),
            )
          : [];
        if (this.has("SessionStart")) {
          const id = this.sessionId(agent) ?? this.fallbackId;
          const previous = agent.appState.get(sessionKey);
          if (previous !== id) {
            if (previous !== undefined || !agent.messages.length)
              context.unshift(
                ...(await this.run("SessionStart", agent)).context,
              );
            agent.appState.set(sessionKey, id);
          }
        }
        if (!context.length) return;
        const extra = context.map((value) => new TextBlock(value));
        if (user)
          messages[index] = new Message({
            ...user,
            content: [...user.content, ...extra],
          });
        else messages.push(new Message({ role: "user", content: extra }));
      });
    }
    if (!this.has("Stop")) return;
    let completed = false;
    const continuationKey = "hooman.plugins.continuation";
    const continued = new WeakSet<object>();
    agent.addHook(BeforeInvocationEvent, (event) => {
      completed = false;
      // A lazy session restore may have replaced appState since we set resume.
      if (continued.has(event.invocationState))
        agent.appState.set(continuationKey, true);
      else if (event.messages.length) agent.appState.delete(continuationKey);
    });
    agent.addHook(
      AfterModelCallEvent,
      (event) => {
        const reason = event.stopData?.stopReason;
        completed =
          !event.retry && (reason === "endTurn" || reason === "stopSequence");
      },
      { order: HookOrder.SDK_LAST },
    );
    agent.addHook(
      AfterInvocationEvent,
      async (event) => {
        if (
          !completed ||
          event.resume !== undefined ||
          agent.cancelSignal.aborted
        )
          return;
        const active = agent.appState.get(continuationKey) === true;
        const result = await this.run("Stop", agent, {
          continuation_active: active,
        });
        if (!result.resume.length || agent.cancelSignal.aborted) return;
        if (active) {
          this.warn("Plugin Stop continuation limit reached.");
          return;
        }
        agent.appState.set(continuationKey, true);
        continued.add(event.invocationState);
        event.resume = result.resume.join("\n");
      },
      { order: HookOrder.SDK_LAST },
    );
  }
}
