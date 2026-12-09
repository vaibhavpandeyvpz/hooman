import { describe, expect, it } from "vitest";
import {
  generateHarnessRetro,
  runShadowComparison,
  type EvalCase,
} from "../src/core/evals/index.js";
import { ExecutionLedger } from "../src/core/governance/index.js";

describe("harness eval suite, shadow model cutover & retro", () => {
  it("recommends promoting cheaper candidate when accuracy holds and rejects on regression", async () => {
    const cases: EvalCase[] = [
      {
        id: "c1",
        name: "Pricing check",
        category: "qa",
        prompt: "What is Pro refund window?",
        assertions: [
          { type: "contains", value: "14 days" },
          { type: "not_contains", value: "90 days" },
          { type: "grounded_citation" },
        ],
      },
    ];

    const promote = await runShadowComparison(
      cases,
      async () => ({
        output: "14 days [source: decision:refunds]",
        costUsd: 0.02,
      }),
      async () => ({
        output: "14 days [source: decision:refunds]",
        costUsd: 0.004,
      }),
    );
    expect(promote.recommendation).toBe("promote");
    expect(promote.costSavingsFraction).toBe(0.8);
    expect(promote.regressions).toEqual([]);

    const reject = await runShadowComparison(
      cases,
      async () => ({
        output: "14 days [source: decision:refunds]",
        costUsd: 0.02,
      }),
      async () => ({
        output: "90 days no source",
        costUsd: 0.002,
      }),
    );
    expect(reject.recommendation).toBe("reject");
    expect(reject.regressions).toEqual(["c1"]);
  });

  it("generates weekly retro summary from execution ledger", () => {
    const ledger = new ExecutionLedger(":memory:");
    try {
      ledger.record({
        eventType: "policy_deny",
        toolName: "shell",
        decision: "deny",
      });
      ledger.record({
        eventType: "usage",
        costUsd: 1.25,
      });

      const retro = generateHarnessRetro(ledger, { sinceDays: 7 });
      expect(retro.policyDenies).toBe(1);
      expect(retro.totalCostUsd).toBe(1.25);
      expect(retro.topBlockedTools[0]).toEqual({ tool: "shell", count: 1 });
      expect(retro.markdown).toContain("# Hooman Harness Retro");
    } finally {
      ledger.close();
    }
  });
});
