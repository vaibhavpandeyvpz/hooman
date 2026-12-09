import {
  runEvalSuite,
  type EvalExecutor,
  type EvalSuiteReport,
} from "./runner.js";
import type { EvalCase } from "./schema.js";

export type ShadowComparisonReport = {
  baseline: EvalSuiteReport;
  candidate: EvalSuiteReport;
  regressions: string[];
  costSavingsFraction: number;
  recommendation: "promote" | "hold" | "reject";
};

/**
 * Shadow-mode model comparison (learned from QRStuff T26-1662): replays real
 * benchmark tasks against a cheaper/fast candidate model alongside the baseline
 * and blocks promotion whenever accuracy drops or regressions occur.
 */
export async function runShadowComparison(
  cases: readonly EvalCase[],
  baselineExecutor: EvalExecutor,
  candidateExecutor: EvalExecutor,
): Promise<ShadowComparisonReport> {
  const [baseline, candidate] = await Promise.all([
    runEvalSuite(cases, baselineExecutor),
    runEvalSuite(cases, candidateExecutor),
  ]);

  const regressions: string[] = [];
  for (let i = 0; i < cases.length; i++) {
    const b = baseline.results[i];
    const c = candidate.results[i];
    if (b?.passed && !c?.passed) {
      regressions.push(b.id);
    }
  }

  const costSavingsFraction =
    baseline.totalCostUsd > 0
      ? Number(
          (
            (baseline.totalCostUsd - candidate.totalCostUsd) /
            baseline.totalCostUsd
          ).toFixed(4),
        )
      : 0;

  let recommendation: "promote" | "hold" | "reject" = "hold";
  if (regressions.length > 0 || candidate.passRate < baseline.passRate) {
    recommendation = "reject";
  } else if (
    candidate.passRate >= baseline.passRate &&
    costSavingsFraction >= 0.1
  ) {
    recommendation = "promote";
  }

  return {
    baseline,
    candidate,
    regressions,
    costSavingsFraction,
    recommendation,
  };
}
