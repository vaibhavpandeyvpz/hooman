import { describe, expect, it } from "vitest";
import {
  BudgetCircuitBreaker,
  ExecutionLedger,
  sanitizeChildEnv,
} from "../src/core/governance/index.js";

describe("enterprise governance: audit ledger, budget circuit breaker & secret isolation", () => {
  it("records immutable events, aggregates daily spend, and trips circuit breakers at 80% / 100%", () => {
    const ledger = new ExecutionLedger(":memory:");
    try {
      const today = new Date().toISOString().slice(0, 10);
      ledger.record({
        profileId: "ops",
        actor: "alice",
        eventType: "usage",
        inputTokens: 1000,
        outputTokens: 500,
        costUsd: 4.0,
      });
      ledger.record({
        profileId: "ops",
        actor: "alice",
        eventType: "policy_deny",
        toolName: "shell",
        decision: "deny",
      });

      const breaker = new BudgetCircuitBreaker(ledger);
      expect(
        breaker.checkDailyBudget({
          capUsd: 10,
          profileId: "ops",
          datePrefix: today,
        }).status,
      ).toBe("ok");

      ledger.record({
        profileId: "ops",
        actor: "alice",
        eventType: "usage",
        costUsd: 4.5,
      });
      expect(
        breaker.checkDailyBudget({
          capUsd: 10,
          profileId: "ops",
          datePrefix: today,
        }).status,
      ).toBe("warning");

      ledger.record({
        profileId: "ops",
        actor: "alice",
        eventType: "usage",
        costUsd: 2.0,
      });
      expect(
        breaker.checkDailyBudget({
          capUsd: 10,
          profileId: "ops",
          datePrefix: today,
        }).status,
      ).toBe("exceeded");
    } finally {
      ledger.close();
    }
  });

  it("strips sensitive credentials from child shell environments unless allowlisted", () => {
    const clean = sanitizeChildEnv(
      {
        PATH: "/usr/bin",
        ANTHROPIC_API_KEY: "secret-1",
        HOOMAN_HOME: "/home/user/.hooman",
        STRIPE_SECRET: "sk_live_abc",
        ALLOWED_TOKEN: "ok",
      },
      ["ALLOWED_TOKEN"],
    );

    expect(clean.PATH).toBe("/usr/bin");
    expect(clean.ALLOWED_TOKEN).toBe("ok");
    expect(clean.ANTHROPIC_API_KEY).toBeUndefined();
    expect(clean.HOOMAN_HOME).toBeUndefined();
    expect(clean.STRIPE_SECRET).toBeUndefined();
  });
});
