import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  emptyHooks,
  HoomanPreToolHooksIntervention,
  HoomanStopGateIntervention,
  isProjectHooksTrusted,
  loadEffectiveHooks,
  resetStopHookAttempts,
  trustProjectHooks,
} from "../src/core/hooks/index.js";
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

function makeAgent() {
  const state = new Map<string, unknown>([
    [MODE_STATE_KEY, "agent"],
    ["sessionId", "sess-test"],
  ]);
  return {
    appState: {
      get: <T = unknown>(key: string) => state.get(key) as T,
      set: (key: string, value: unknown) => {
        state.set(key, value);
      },
    },
  };
}

describe("deterministic lifecycle hooks & stop gate", () => {
  it("refuses untrusted project hooks until explicitly trusted and re-verifies digest on change", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-hooks-"));
    tempDirs.push(dir);
    const projectHooks = join(dir, "hooks.json");
    const trustStore = join(dir, "trusted-hooks.json");

    writeFileSync(
      projectHooks,
      JSON.stringify({
        PreToolUse: [
          {
            id: "check",
            matcher: "shell",
            command: 'node -e "process.exit(0)"',
          },
        ],
      }),
    );

    const beforeTrust = loadEffectiveHooks({
      projectPath: projectHooks,
      userPath: join(dir, "missing-user.json"),
      trustStorePath: trustStore,
    });
    expect(beforeTrust.PreToolUse).toHaveLength(0);
    expect(beforeTrust.untrustedProjectHooksPath).toBe(projectHooks);
    expect(isProjectHooksTrusted(projectHooks, { storePath: trustStore })).toBe(
      false,
    );

    trustProjectHooks(projectHooks, { storePath: trustStore });
    expect(isProjectHooksTrusted(projectHooks, { storePath: trustStore })).toBe(
      true,
    );

    const afterTrust = loadEffectiveHooks({
      projectPath: projectHooks,
      userPath: join(dir, "missing-user.json"),
      trustStorePath: trustStore,
    });
    expect(afterTrust.PreToolUse).toHaveLength(1);

    // Tampering invalidates trust
    writeFileSync(
      projectHooks,
      JSON.stringify({
        PreToolUse: [{ id: "tampered", command: 'node -e "process.exit(2)"' }],
      }),
    );
    expect(isProjectHooksTrusted(projectHooks, { storePath: trustStore })).toBe(
      false,
    );
  });

  it("blocks PreToolUse when hook exits with code 2 and returns stderr reason", async () => {
    const hooks = emptyHooks();
    hooks.PreToolUse.push({
      id: "deny-check",
      matcher: "shell",
      command: `node -e "process.stderr.write('Blocked by custom guardrail'); process.exit(2)"`,
    });

    const intervention = new HoomanPreToolHooksIntervention({
      resolveHooks: () => hooks,
    });
    const agent = makeAgent();

    const blocked = await intervention.beforeToolCall({
      agent,
      toolUse: {
        name: "shell",
        toolUseId: "t1",
        input: { command: "echo hi" },
      },
    } as never);
    expect(blocked.type).toBe("deny");
    if (blocked.type === "deny") {
      expect(blocked.reason).toContain("Blocked by custom guardrail");
    }

    // Non-matching tool proceeds cleanly
    const allowed = await intervention.beforeToolCall({
      agent,
      toolUse: { name: "read_file", toolUseId: "t2", input: { path: "a.ts" } },
    } as never);
    expect(allowed.type).toBe("proceed");
  });

  it("guides the agent back on Stop verification failure and respects maxRetries", async () => {
    const hooks = emptyHooks();
    hooks.Stop.push({
      id: "verify-build",
      command: `node -e "process.stderr.write('TS2322 type mismatch'); process.exit(1)"`,
      maxRetries: 2,
    });

    const intervention = new HoomanStopGateIntervention({
      resolveHooks: () => hooks,
    });
    const agent = makeAgent();
    resetStopHookAttempts(agent);

    // Attempt 1 -> guide
    const r1 = await intervention.afterModelCall({
      agent,
      stopData: { stopReason: "endTurn" },
    } as never);
    expect(r1.type).toBe("guide");
    if (r1.type === "guide") {
      expect(r1.feedback).toContain("TS2322 type mismatch");
      expect(r1.feedback).toContain("1/2");
    }

    // Attempt 2 -> guide
    const r2 = await intervention.afterModelCall({
      agent,
      stopData: { stopReason: "endTurn" },
    } as never);
    expect(r2.type).toBe("guide");

    // Attempt 3 -> retries exhausted -> proceed so turn can terminate cleanly
    const r3 = await intervention.afterModelCall({
      agent,
      stopData: { stopReason: "endTurn" },
    } as never);
    expect(r3.type).toBe("proceed");
  });

  it("allows Stop immediately when verification hook passes", async () => {
    const hooks = emptyHooks();
    hooks.Stop.push({
      id: "verify-ok",
      command: `node -e "process.exit(0)"`,
    });

    const intervention = new HoomanStopGateIntervention({
      resolveHooks: () => hooks,
    });
    const agent = makeAgent();

    const result = await intervention.afterModelCall({
      agent,
      stopData: { stopReason: "endTurn" },
    } as never);
    expect(result.type).toBe("proceed");
  });
});
