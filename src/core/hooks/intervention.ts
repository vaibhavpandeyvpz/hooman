import {
  InterventionActions,
  InterventionHandler,
  type AfterModelCallEvent,
  type BeforeToolCallEvent,
} from "@strands-agents/sdk";
import { SteeringHandler } from "@strands-agents/sdk/vended-interventions/steering";
import { matchWildcard } from "../approvals/wildcard.js";
import { getModeState } from "../state/session-mode.js";
import { getCwd } from "../utils/cwd-context.js";
import { loadEffectiveHooks, type LoadHooksOptions } from "./loader.js";
import { runHookCommand } from "./runner.js";
import type { EffectiveHooks, HookEntry } from "./schema.js";

export const STOP_HOOK_ATTEMPTS_KEY = "hooman.stopHookAttempts";
const DEFAULT_STOP_MAX_RETRIES = 3;

function readStringAppState(
  agent: { appState: { get(key: string): unknown } },
  key: string,
): string | undefined {
  const value = agent.appState.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readStopAttempts(agent: {
  appState: { get(key: string): unknown };
}): number {
  const value = agent.appState.get(STOP_HOOK_ATTEMPTS_KEY);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function resetStopHookAttempts(agent: {
  appState: { set(key: string, value: unknown): void };
}): void {
  agent.appState.set(STOP_HOOK_ATTEMPTS_KEY, 0);
}

export function matchingHooks(
  entries: readonly HookEntry[],
  toolName: string,
): HookEntry[] {
  return entries.filter((entry) =>
    matchWildcard(toolName, entry.matcher ?? "*"),
  );
}

export type HoomanHooksInterventionOptions = {
  resolveHooks?: () => EffectiveHooks;
  loadOptions?: LoadHooksOptions;
  cwd?: string;
};

/**
 * Deterministic `PreToolUse` lifecycle hook handler: runs before tool execution;
 * exit code 2 (or non-zero with `failClosed: true`) blocks the call and returns
 * stderr/stdout as the denial reason.
 */
export class HoomanPreToolHooksIntervention extends InterventionHandler {
  public readonly name = "hooman:hooks-pre-tool";
  private readonly resolveHooks: () => EffectiveHooks;
  private readonly cwd?: string;

  public constructor(options: HoomanHooksInterventionOptions = {}) {
    super();
    this.resolveHooks =
      options.resolveHooks ?? (() => loadEffectiveHooks(options.loadOptions));
    this.cwd = options.cwd;
  }

  public override async beforeToolCall(
    event: BeforeToolCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny>
  > {
    const hooks = this.resolveHooks();
    const matched = matchingHooks(hooks.PreToolUse, event.toolUse.name);
    if (matched.length === 0) {
      return InterventionActions.proceed();
    }

    const cwd = this.cwd ?? getCwd();
    const sessionId = readStringAppState(event.agent, "sessionId");
    const mode = getModeState(event.agent).mode;

    for (const entry of matched) {
      const result = await runHookCommand(entry, {
        event: "PreToolUse",
        cwd,
        sessionId,
        mode,
        toolName: event.toolUse.name,
        toolInput: event.toolUse.input,
      });

      const blocked =
        result.exitCode === 2 ||
        (entry.failClosed === true &&
          (result.timedOut || result.exitCode !== 0));
      if (blocked) {
        const label = entry.id ?? entry.command;
        const detail =
          result.stderr ||
          result.stdout ||
          (result.timedOut
            ? `Hook "${label}" timed out.`
            : `Blocked by PreToolUse hook "${label}" (exit ${result.exitCode ?? "unknown"}).`);
        return InterventionActions.deny(detail);
      }
    }

    return InterventionActions.proceed();
  }
}

/**
 * Deterministic `Stop` verification oracle: runs when the model attempts to
 * finish a turn (`event.stopData`); any non-zero exit guides the model back to
 * fix the failure up to `maxRetries`.
 */
export class HoomanStopGateIntervention extends SteeringHandler {
  public readonly name = "hooman:hooks-stop-gate";
  private readonly resolveHooks: () => EffectiveHooks;
  private readonly cwd?: string;

  public constructor(options: HoomanHooksInterventionOptions = {}) {
    super();
    this.resolveHooks =
      options.resolveHooks ?? (() => loadEffectiveHooks(options.loadOptions));
    this.cwd = options.cwd;
  }

  public override async afterModelCall(
    event: AfterModelCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.guide>
  > {
    if (!event.stopData) {
      return InterventionActions.proceed();
    }

    const hooks = this.resolveHooks();
    if (hooks.Stop.length === 0) {
      return InterventionActions.proceed();
    }

    const attempts = readStopAttempts(event.agent);
    const maxRetries = Math.max(
      ...hooks.Stop.map(
        (entry) => entry.maxRetries ?? DEFAULT_STOP_MAX_RETRIES,
      ),
    );
    if (attempts >= maxRetries) {
      return InterventionActions.proceed();
    }

    const cwd = this.cwd ?? getCwd();
    const sessionId = readStringAppState(event.agent, "sessionId");
    const mode = getModeState(event.agent).mode;

    const failures: string[] = [];
    for (const entry of hooks.Stop) {
      const entryMax = entry.maxRetries ?? DEFAULT_STOP_MAX_RETRIES;
      if (attempts >= entryMax) {
        continue;
      }
      const result = await runHookCommand(entry, {
        event: "Stop",
        cwd,
        sessionId,
        mode,
        attempt: attempts + 1,
      });
      if (result.timedOut || result.exitCode !== 0) {
        const label = entry.id ?? entry.command;
        const output = [result.stderr, result.stdout]
          .filter(Boolean)
          .join("\n")
          .trim();
        failures.push(
          [
            `Stop verification hook failed: ${label} (${result.timedOut ? "timed out" : `exit ${result.exitCode ?? "unknown"}`})`,
            output ? output : "(no output)",
          ].join("\n"),
        );
      }
    }

    if (failures.length === 0) {
      return InterventionActions.proceed();
    }

    event.agent.appState.set(STOP_HOOK_ATTEMPTS_KEY, attempts + 1);
    return InterventionActions.guide(
      [
        `Verification gate failed (attempt ${attempts + 1}/${maxRetries}). Fix the issues below before finishing:`,
        "",
        ...failures,
      ].join("\n"),
    );
  }
}

export function createHooksInterventions(
  options?: HoomanHooksInterventionOptions,
): [HoomanPreToolHooksIntervention, HoomanStopGateIntervention] {
  return [
    new HoomanPreToolHooksIntervention(options),
    new HoomanStopGateIntervention(options),
  ];
}
