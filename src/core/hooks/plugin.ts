import {
  AfterToolCallEvent,
  BeforeInvocationEvent,
  HookOrder,
  TextBlock,
  type Plugin,
} from "@strands-agents/sdk";
import { getModeState } from "../state/session-mode.js";
import { getCwd } from "../utils/cwd-context.js";
import { matchingHooks, resetStopHookAttempts } from "./intervention.js";
import { loadEffectiveHooks, type LoadHooksOptions } from "./loader.js";
import { runHookCommand } from "./runner.js";
import type { EffectiveHooks } from "./schema.js";

const SESSION_START_RAN_KEY = "hooman.sessionStartHooksRan";

function readStringAppState(
  agent: { appState: { get(key: string): unknown } },
  key: string,
): string | undefined {
  const value = agent.appState.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function summarizeToolResult(event: AfterToolCallEvent): string {
  const blocks = event.result?.content ?? [];
  const parts: string[] = [];
  for (const block of blocks) {
    if (block && typeof block === "object" && "text" in block) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) {
        parts.push(text);
      }
    }
  }
  return parts.join("\n").slice(0, 8 * 1024);
}

export type CreateHooksPluginOptions = {
  resolveHooks?: () => EffectiveHooks;
  loadOptions?: LoadHooksOptions;
  cwd?: string;
};

/**
 * Wires `SessionStart` (once per session on first invocation), resets
 * `Stop` retry attempts each turn, and executes `PostToolUse` hooks after
 * tool execution, appending diagnostic feedback directly into tool output.
 */
export function createHooksPlugin(
  options: CreateHooksPluginOptions = {},
): Plugin {
  const resolveHooks =
    options.resolveHooks ?? (() => loadEffectiveHooks(options.loadOptions));

  return {
    name: "hooman:hooks",
    initAgent(agent): void {
      agent.addHook(
        BeforeInvocationEvent,
        async (event) => {
          resetStopHookAttempts(event.agent);
          if (event.agent.appState.get(SESSION_START_RAN_KEY) === true) {
            return;
          }
          event.agent.appState.set(SESSION_START_RAN_KEY, true);

          const hooks = resolveHooks();
          if (hooks.SessionStart.length === 0) {
            return;
          }
          const cwd = options.cwd ?? getCwd();
          const sessionId = readStringAppState(event.agent, "sessionId");
          const mode = getModeState(event.agent).mode;
          for (const entry of hooks.SessionStart) {
            await runHookCommand(entry, {
              event: "SessionStart",
              cwd,
              sessionId,
              mode,
            });
          }
        },
        { order: HookOrder.SDK_FIRST },
      );

      agent.addHook(
        AfterToolCallEvent,
        async (event) => {
          const hooks = resolveHooks();
          const matched = matchingHooks(hooks.PostToolUse, event.toolUse.name);
          if (matched.length === 0) {
            return;
          }
          const cwd = options.cwd ?? getCwd();
          const sessionId = readStringAppState(event.agent, "sessionId");
          const mode = getModeState(event.agent).mode;
          const toolOutput = summarizeToolResult(event);

          const feedback: string[] = [];
          for (const entry of matched) {
            const result = await runHookCommand(entry, {
              event: "PostToolUse",
              cwd,
              sessionId,
              mode,
              toolName: event.toolUse.name,
              toolInput: event.toolUse.input,
              toolOutput,
            });
            const output = [result.stderr, result.stdout]
              .filter(Boolean)
              .join("\n")
              .trim();
            if (result.timedOut || result.exitCode !== 0 || output) {
              const label = entry.id ?? entry.command;
              const status = result.timedOut
                ? "timed out"
                : result.exitCode !== 0
                  ? `exit ${result.exitCode ?? "unknown"}`
                  : "ok";
              feedback.push(
                `[PostToolUse hook: ${label} (${status})]${output ? `\n${output}` : ""}`,
              );
            }
          }

          if (feedback.length > 0 && event.result?.content) {
            event.result.content.push(new TextBlock(feedback.join("\n\n")));
          }
        },
        { order: HookOrder.SDK_LAST },
      );
    },
  };
}
