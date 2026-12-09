import type { ExecutionLedger } from "./ledger.js";

export type BudgetCheckResult =
  | { status: "ok"; spentUsd: number; capUsd: number }
  | { status: "warning"; spentUsd: number; capUsd: number; message: string }
  | { status: "exceeded"; spentUsd: number; capUsd: number; message: string };

/**
 * Daily spend circuit breaker checked before turns/daemon invocations.
 * Alerts at 80% utilization and halts cleanly at 100%.
 */
export class BudgetCircuitBreaker {
  private readonly ledger: ExecutionLedger;

  public constructor(ledger: ExecutionLedger) {
    this.ledger = ledger;
  }

  public checkDailyBudget(options: {
    capUsd: number;
    profileId?: string;
    actor?: string;
    datePrefix?: string;
  }): BudgetCheckResult {
    const spend = this.ledger.spendForDay({
      datePrefix: options.datePrefix,
      profileId: options.profileId,
      actor: options.actor,
    });
    const ratio = options.capUsd > 0 ? spend.costUsd / options.capUsd : 1;
    if (ratio >= 1) {
      return {
        status: "exceeded",
        spentUsd: spend.costUsd,
        capUsd: options.capUsd,
        message: `Daily budget cap exceeded ($${spend.costUsd.toFixed(4)} / $${options.capUsd.toFixed(2)}).`,
      };
    }
    if (ratio >= 0.8) {
      return {
        status: "warning",
        spentUsd: spend.costUsd,
        capUsd: options.capUsd,
        message: `Approaching daily budget cap ($${spend.costUsd.toFixed(4)} / $${options.capUsd.toFixed(2)}).`,
      };
    }
    return {
      status: "ok",
      spentUsd: spend.costUsd,
      capUsd: options.capUsd,
    };
  }
}
