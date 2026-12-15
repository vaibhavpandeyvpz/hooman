import { execFile } from "node:child_process";
import {
  AfterInvocationEvent,
  AfterToolCallEvent,
  AfterToolsEvent,
  BeforeInvocationEvent,
  BeforeToolCallEvent,
  HookOrder,
  InterruptEvent,
  InterventionActions,
  InterventionHandler,
  type LocalAgent,
} from "@strands-agents/sdk";
import { z } from "zod";
import type { CommandHook, HookEventName } from "./hook-config.js";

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
        if (event === "BeforeToolCallEvent" && stdout) {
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

  const beforeTool = forEvent("BeforeToolCallEvent").length > 0;
  const intervention = beforeTool
    ? new (class extends InterventionHandler {
        override readonly name = "hooman:command-hooks";
        override async beforeToolCall(event: BeforeToolCallEvent) {
          const reason = await dispatch(
            "BeforeToolCallEvent",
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
    if (forEvent("BeforeInvocationEvent").length) {
      agent.addHook(BeforeInvocationEvent, async (event) => {
        await dispatch("BeforeInvocationEvent", event.agent);
      });
    }
    if (forEvent("AfterInvocationEvent").length) {
      agent.addHook(
        AfterInvocationEvent,
        async (event) => {
          await dispatch("AfterInvocationEvent", event.agent);
        },
        { order: HookOrder.SDK_LAST },
      ); // Run after the default-order snapshot save.
    }
    if (forEvent("AfterToolCallEvent").length) {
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
        await dispatch("AfterToolCallEvent", event.agent, { outcome }, event);
      });
    }
    if (forEvent("AfterToolsEvent").length) {
      agent.addHook(AfterToolsEvent, async (event) => {
        const results = event.message.content.flatMap((block) =>
          block.type === "toolResultBlock"
            ? [{ callId: block.toolUseId, status: block.status }]
            : [],
        );
        await dispatch("AfterToolsEvent", event.agent, { results });
      });
    }
    if (forEvent("InterruptEvent").length) {
      agent.addHook(InterruptEvent, async (event) => {
        const { id, name, source } = event.interrupt;
        await dispatch("InterruptEvent", event.agent, {
          interrupt: { id, name, source },
        });
      });
    }
  }
  return { attach, intervention };
}
