import {
  InterventionActions,
  InterventionHandler,
  type BeforeToolCallEvent,
} from "@strands-agents/sdk";
import { evaluatePolicy } from "./evaluator.js";
import { loadEffectivePolicy, type LoadPolicyOptions } from "./loader.js";
import type { EffectivePolicy } from "./schema.js";

const POLICY_REQUIRE_APPROVAL_KEY = "hooman.policyRequireApproval";

type AppStateLike = {
  get<T = unknown>(key: string): T;
  set(key: string, value: unknown): void;
};

type AgentLike = {
  appState: AppStateLike;
};

/**
 * Records that the given toolUseId was flagged as `require_approval` by the
 * policy engine so downstream `HoomanToolApprovalIntervention` forces a prompt
 * even when `--yolo` or an allowlist rule would otherwise auto-approve.
 */
export function markPolicyRequiresApproval(
  agent: AgentLike,
  toolUseId: string,
  reason: string,
): void {
  const existing = agent.appState.get<Record<string, string> | undefined>(
    POLICY_REQUIRE_APPROVAL_KEY,
  );
  agent.appState.set(POLICY_REQUIRE_APPROVAL_KEY, {
    ...(existing ?? {}),
    [toolUseId]: reason,
  });
}

/**
 * Reads and consumes a pending policy `require_approval` flag for `toolUseId`.
 */
export function consumePolicyRequiresApproval(
  agent: AgentLike,
  toolUseId: string,
): string | null {
  const existing = agent.appState.get<Record<string, string> | undefined>(
    POLICY_REQUIRE_APPROVAL_KEY,
  );
  if (!existing || !(toolUseId in existing)) {
    return null;
  }
  const reason = existing[toolUseId] ?? null;
  const next = { ...existing };
  delete next[toolUseId];
  agent.appState.set(POLICY_REQUIRE_APPROVAL_KEY, next);
  return reason;
}

export type HoomanPolicyInterventionOptions = {
  /** Override policy resolution (useful for testing or daemon profile overrides). */
  resolvePolicy?: () => EffectivePolicy;
  loadOptions?: LoadPolicyOptions;
};

/**
 * Non-bypassable policy intervention evaluated BEFORE tool approvals.
 * Neither `--yolo` nor `allowlist.json` can override a policy `deny` or
 * `requireApproval` match.
 */
export class HoomanPolicyIntervention extends InterventionHandler {
  public readonly name = "hooman:policy";
  private readonly resolvePolicy: () => EffectivePolicy;

  public constructor(options: HoomanPolicyInterventionOptions = {}) {
    super();
    this.resolvePolicy =
      options.resolvePolicy ?? (() => loadEffectivePolicy(options.loadOptions));
  }

  public override beforeToolCall(
    event: BeforeToolCallEvent,
  ):
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny> {
    const policy = this.resolvePolicy();
    const result = evaluatePolicy(
      event.toolUse.name,
      event.toolUse.input,
      policy,
    );

    if (result.decision === "deny") {
      return InterventionActions.deny(result.reason);
    }

    if (result.decision === "require_approval") {
      markPolicyRequiresApproval(
        event.agent,
        event.toolUse.toolUseId,
        result.reason,
      );
    }

    return InterventionActions.proceed();
  }
}

export function createPolicyIntervention(
  options?: HoomanPolicyInterventionOptions,
): HoomanPolicyIntervention {
  return new HoomanPolicyIntervention(options);
}
