import { gradeOutput, type AssertionGrade } from "./graders.js";
import type { EvalCase } from "./schema.js";

export type EvalExecutorOutput = {
  output: string;
  costUsd?: number;
  latencyMs?: number;
};

export type EvalExecutor = (evalCase: EvalCase) => Promise<EvalExecutorOutput>;

export type EvalCaseResult = {
  id: string;
  name: string;
  category: string;
  passed: boolean;
  output: string;
  costUsd: number;
  latencyMs: number;
  grades: AssertionGrade[];
};

export type EvalSuiteReport = {
  total: number;
  passed: number;
  passRate: number;
  totalCostUsd: number;
  avgLatencyMs: number;
  results: EvalCaseResult[];
};

export async function runEvalSuite(
  cases: readonly EvalCase[],
  executor: EvalExecutor,
): Promise<EvalSuiteReport> {
  const results: EvalCaseResult[] = [];
  let passedCount = 0;
  let totalCostUsd = 0;
  let totalLatencyMs = 0;

  for (const c of cases) {
    const started = Date.now();
    const res = await executor(c);
    const latencyMs = res.latencyMs ?? Date.now() - started;
    const costUsd = res.costUsd ?? 0;
    const graded = gradeOutput(res.output, c.assertions);
    if (graded.passed) {
      passedCount++;
    }
    totalCostUsd += costUsd;
    totalLatencyMs += latencyMs;
    results.push({
      id: c.id,
      name: c.name,
      category: c.category,
      passed: graded.passed,
      output: res.output,
      costUsd,
      latencyMs,
      grades: graded.details,
    });
  }

  return {
    total: cases.length,
    passed: passedCount,
    passRate: cases.length > 0 ? passedCount / cases.length : 0,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    avgLatencyMs:
      cases.length > 0 ? Math.round(totalLatencyMs / cases.length) : 0,
    results,
  };
}
