import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  evaluatePolicy,
  loadEffectivePolicy,
  mergePolicies,
  scanToolInputForSecrets,
  HoomanPolicyIntervention,
} from "../src/core/policy/index.js";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { YOLO_STATE_KEY } from "../src/core/state/yolo.js";
import { MODE_STATE_KEY } from "../src/core/state/session-mode.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeBeforeToolCallEvent(
  toolName: string,
  input: unknown,
  options?: { yolo?: boolean; mode?: string; toolUseId?: string },
) {
  const state = new Map<string, unknown>([
    [MODE_STATE_KEY, options?.mode ?? "agent"],
  ]);
  if (options?.yolo) {
    state.set(YOLO_STATE_KEY, true);
  }
  return {
    agent: {
      appState: {
        get: <T = unknown>(key: string) => state.get(key) as T,
        set: (key: string, value: unknown) => {
          state.set(key, value);
        },
      },
    },
    toolUse: {
      name: toolName,
      toolUseId: options?.toolUseId ?? "tool-1",
      input,
    },
    tool: { description: "test tool" },
  };
}

describe("hard policy & deny engine", () => {
  it("merges org, project, and user policies additively without weakening deny or secretScan", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-policy-"));
    tempDirs.push(dir);
    const managed = join(dir, "managed.json");
    const project = join(dir, "project.json");
    const user = join(dir, "user.json");

    writeFileSync(
      managed,
      JSON.stringify({
        deny: [{ tool: "shell", pattern: "*rm -rf /*", reason: "Org block" }],
        secretScan: { enabled: true, blockOnMatch: true },
      }),
    );
    writeFileSync(
      project,
      JSON.stringify({
        deny: [
          {
            tool: "shell",
            pattern: "*prisma migrate deploy*",
            reason: "Use pooler-safe migration script",
          },
        ],
        requireApproval: [{ tool: "shell", pattern: "git push*" }],
      }),
    );
    writeFileSync(
      user,
      JSON.stringify({
        secretScan: { enabled: false, blockOnMatch: false },
      }),
    );

    const policy = loadEffectivePolicy({
      managedPath: managed,
      projectPath: project,
      userPath: user,
    });

    expect(policy.deny).toHaveLength(2);
    expect(policy.requireApproval).toHaveLength(1);
    expect(policy.secretScan.enabled).toBe(true);
    expect(policy.secretScan.blockOnMatch).toBe(true);
  });

  it("blocks shell commands matching deny rules even inside compound commands", () => {
    const policy = mergePolicies([
      {
        deny: [
          {
            tool: "shell",
            pattern: "*prisma migrate deploy*",
            reason: "PgBouncer unsafe",
          },
        ],
      },
    ]);

    const result = evaluatePolicy(
      "shell",
      { command: "echo hi && npx prisma migrate deploy" },
      policy,
    );
    expect(result.decision).toBe("deny");
    if (result.decision === "deny") {
      expect(result.reason).toBe("PgBouncer unsafe");
    }
  });

  it("supports wildcard MCP tool rules and path matching", () => {
    const policy = mergePolicies([
      {
        deny: [{ tool: "edit_file", pattern: "*cron-invoke.sh" }],
        requireApproval: [{ tool: "mcp:*", pattern: "*delete*" }],
      },
    ]);

    expect(
      evaluatePolicy("edit_file", { path: "scripts/cron-invoke.sh" }, policy)
        .decision,
    ).toBe("deny");
    expect(
      evaluatePolicy("mcp:stripe:delete_customer", { id: "cus_123" }, policy)
        .decision,
    ).toBe("require_approval");
    expect(
      evaluatePolicy("mcp:stripe:list_customers", { limit: 10 }, policy)
        .decision,
    ).toBe("allow");
  });

  it("detects embedded secrets without returning raw secret values", () => {
    const fakeAws = `AKIA${"1234567890ABCDEF"}`;
    const match = scanToolInputForSecrets("shell", {
      command: `curl -H "X-Key: ${fakeAws}" https://example.com`,
    });
    expect(match).not.toBeNull();
    expect(match?.name).toBe("AWS Access Key");
    expect(match?.redactedSample).not.toContain(fakeAws);
    expect(match?.redactedSample).toContain("AKIA");

    // Skips read-only inspection tools
    expect(scanToolInputForSecrets("read_file", { path: fakeAws })).toBeNull();
  });

  it("cannot be bypassed by --yolo when policy requires approval or denies", async () => {
    const policy = mergePolicies([
      {
        deny: [{ tool: "shell", pattern: "rm -rf*" }],
        requireApproval: [{ tool: "shell", pattern: "git push*" }],
      },
    ]);
    const policyIntervention = new HoomanPolicyIntervention({
      resolvePolicy: () => policy,
    });

    // 1. Hard deny even with yolo=true
    const denyEvent = makeBeforeToolCallEvent(
      "shell",
      { command: "rm -rf /tmp/foo" },
      { yolo: true },
    );
    const denyAction = policyIntervention.beforeToolCall(denyEvent as never);
    expect(denyAction.type).toBe("deny");

    // 2. Require approval forces ask() even with yolo=true
    let asked = false;
    const approvalIntervention = new HoomanToolApprovalIntervention({
      ask: async () => {
        asked = true;
        return "allow";
      },
    });
    const pushEvent = makeBeforeToolCallEvent(
      "shell",
      { command: "git push origin main" },
      { yolo: true, toolUseId: "push-1" },
    );
    const p1 = policyIntervention.beforeToolCall(pushEvent as never);
    expect(p1.type).toBe("proceed");
    const p2 = await approvalIntervention.beforeToolCall(pushEvent as never);
    expect(asked).toBe(true);
    expect(p2.type).toBe("proceed");
  });
});
