import { execFile } from "node:child_process";
import {
  AfterToolCallEvent,
  AgentResultEvent,
  BeforeInvocationEvent,
  BeforeToolCallEvent,
  HookOrder,
  InterventionActions,
  InterventionHandler,
  type LocalAgent,
} from "@strands-agents/sdk";
import { z } from "zod";
import type { CommandHook, HookEventName } from "./hook-config.js";

const startedSessionKey = "hooman.hooks.startedSession";
type ToolCall = Pick<BeforeToolCallEvent, "toolUse">;
type HookEvent = ToolCall & Pick<BeforeToolCallEvent, "agent">;
type SessionContext = { sessionId?: string; transcript?: string };

const decisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("proceed") }),
  z.strictObject({
    decision: z.literal("block"),
    reason: z.string().trim().min(1).max(1000),
  }),
]);

function execute(
  hook: CommandHook,
  cwd: string,
  payload: object,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = JSON.stringify(payload);
    const child = execFile(
      hook.command,
      hook.args,
      {
        cwd,
        shell: false,
        windowsHide: true,
        timeout: hook.timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: 64 * 1024,
      },
      (error, stdout) => {
        if (error) {
          // Node's error message can contain the configured args and hook stderr.
          reject(
            new Error(
              error.killed
                ? "command timed out or was killed"
                : `command failed (${error.code ?? "unknown error"})`,
            ),
          );
        } else {
          resolve(stdout.trim());
        }
      },
    );
    child.stdin?.on("error", () => {
      // A hook is allowed to exit without reading the payload.
    });
    child.stdin?.end(input + "\n");
  });
}

export function createCommandHooks(
  hooks: CommandHook[],
  cwd: string,
  session: (agent: LocalAgent) => SessionContext,
  warn: (message: string) => void = console.warn,
): {
  attach: (agent: LocalAgent) => void;
  intervention: InterventionHandler | undefined;
} {
  const forEvent = (name: HookEventName) =>
    hooks.filter((hook) => hook.event === name);
  async function dispatch(
    event: HookEventName,
    agent: LocalAgent,
    extra?: object,
    call?: HookEvent,
  ): Promise<string | undefined> {
    for (const hook of forEvent(event)) {
      if (
        hook.match &&
        (!call || !hook.match.tools.includes(call.toolUse.name))
      )
        continue;
      try {
        const stdout = await execute(hook, cwd, {
          version: 1,
          event,
          hookId: hook.id,
          cwd,
          ...session(agent),
          ...extra,
          ...(call && {
            tool: {
              name: call.toolUse.name,
              callId: call.toolUse.toolUseId,
              ...(hook.includeToolInput && { input: call.toolUse.input }),
            },
          }),
        });
        if (event === "PreToolUse" && stdout) {
          let decision: z.output<typeof decisionSchema>;
          try {
            decision = decisionSchema.parse(JSON.parse(stdout));
          } catch {
            throw new Error("invalid decision JSON on stdout");
          }
          if (decision.decision === "block") return decision.reason;
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : "unknown error";
        warn(`Hooks: ${hook.id}: ${reason}`);
        if (hook.onError === "block")
          return `Hook ${hook.id} failed: ${reason}`;
      }
    }
  }

  const beforeTool = forEvent("PreToolUse").length > 0;
  const intervention = beforeTool
    ? new (class extends InterventionHandler {
        override readonly name = "hooman:command-hooks";
        override async beforeToolCall(event: BeforeToolCallEvent) {
          const reason = await dispatch(
            "PreToolUse",
            event.agent,
            undefined,
            event,
          );
          return reason
            ? InterventionActions.deny(reason)
            : InterventionActions.proceed();
        }
      })()
    : undefined;

  function attach(agent: LocalAgent): void {
    const start = forEvent("SessionStart").length > 0;
    const submit = forEvent("UserPromptSubmit").length > 0;
    if (start || submit) {
      // Strands reuses the request context for internal continuations.
      const submitted = new WeakSet<object>();
      agent.addHook(BeforeInvocationEvent, async (event) => {
        const request = event.invocationContext ?? event.invocationState;
        if (submitted.has(request)) return;
        submitted.add(request);
        if (start) {
          // Persist across restores, including sessions sharing a lazy agent.
          const id = session(agent).sessionId ?? true;
          const previous = agent.appState.get(startedSessionKey);
          if (previous !== id) {
            agent.appState.set(startedSessionKey, id);
            if (previous !== undefined || !agent.messages.length) {
              await dispatch("SessionStart", agent);
            }
          }
        }
        // Interrupt and checkpoint resumes carry no new user messages.
        if (
          submit &&
          event.messages.some((message) => message.role === "user")
        ) {
          await dispatch("UserPromptSubmit", agent);
        }
      });
    }
    if (forEvent("Stop").length) {
      // Only the final response yields control, after any goal retries.
      agent.addHook(AgentResultEvent, async ({ agent, result }) => {
        if (
          result.stopReason === "endTurn" ||
          result.stopReason === "stopSequence"
        ) {
          await dispatch("Stop", agent);
        }
      });
    }
    if (forEvent("PostToolUse").length) {
      const attempted = new WeakMap<object, Map<string, BeforeToolCallEvent>>();
      agent.addHook(
        BeforeToolCallEvent,
        (event) => {
          let calls = attempted.get(event.invocationState);
          if (!calls) {
            calls = new Map();
            attempted.set(event.invocationState, calls);
          }
          calls.set(event.toolUse.toolUseId, event);
        },
        { order: HookOrder.SDK_FIRST },
      );
      agent.addHook(AfterToolCallEvent, async (event) => {
        const calls = attempted.get(event.invocationState);
        const before = calls?.get(event.toolUse.toolUseId);
        calls?.delete(event.toolUse.toolUseId);
        const outcome =
          event.result.status === "success"
            ? "success"
            : before?.cancel || event.agent.cancelSignal.aborted
              ? "cancelled"
              : "error";
        await dispatch("PostToolUse", event.agent, { outcome }, event);
      });
    }
  }
  return { attach, intervention };
}
