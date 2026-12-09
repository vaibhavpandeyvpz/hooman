import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tool } from "@strands-agents/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { Config } from "../src/core/config.js";
import {
  createSubagentRegistry,
  createSubagentTools,
  LAUNCH_SUBAGENT_TOOL_NAME,
  LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME,
} from "../src/core/subagents/index.js";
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

function writeTempConfig(dir: string, extra?: Record<string, unknown>): Config {
  const cfgPath = join(dir, "config.json");
  writeFileSync(
    cfgPath,
    JSON.stringify({
      name: "Hooman",
      providers: [
        { name: "openai", provider: "openai", options: { apiKey: "test-key" } },
      ],
      llms: [
        {
          name: "primary-deep",
          provider: "openai",
          options: { model: "gpt-4.1" },
          default: true,
        },
        {
          name: "worker-fast",
          provider: "openai",
          options: { model: "gpt-4.1-mini" },
          default: false,
        },
      ],
      ...(extra ?? {}),
    }),
  );
  return new Config(cfgPath);
}

describe("custom markdown subagents, parallel fan-out & model-tier routing", () => {
  it("loads custom Markdown subagents from user and project dirs with project override", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-subagents-"));
    tempDirs.push(dir);
    const userAgents = join(dir, "user-agents");
    const projectAgents = join(dir, "project-agents");
    mkdirSync(userAgents, { recursive: true });
    mkdirSync(projectAgents, { recursive: true });

    writeFileSync(
      join(userAgents, "sec-audit.md"),
      `---
id: sec-audit
name: User Security Auditor
description: User-level security audit
modelTier: fast
readOnly: true
tools: [read_file, grep]
---
Audit security vulnerabilities from user dir.`,
    );
    writeFileSync(
      join(projectAgents, "sec-audit.md"),
      `---
id: sec-audit
name: Project Security Auditor
description: Project-level security audit overriding user
modelTier: deep
readOnly: false
tools: [read_file, grep, edit_file]
---
Audit security vulnerabilities from project dir.`,
    );

    const cfg = writeTempConfig(dir);
    const registry = createSubagentRegistry(cfg, {
      userAgentsDir: userAgents,
      projectAgentsDir: projectAgents,
    });

    const custom = registry.byId.get("sec-audit");
    expect(custom).toBeDefined();
    expect(custom?.name).toBe("Project Security Auditor");
    expect(custom?.modelTier).toBe("deep");
    expect(custom?.readOnly).toBe(false);
    expect(custom?.allowedTools).toEqual(["read_file", "grep", "edit_file"]);
    expect(custom?.instructions).toContain("from project dir");
  });

  it("resolves semantic model tiers and returns undefined for unmapped/unknown models", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-routing-"));
    tempDirs.push(dir);
    const cfg = writeTempConfig(dir, {
      routing: {
        fast: "worker-fast",
        deep: "primary-deep",
        extraction: "nonexistent-model",
      },
    });

    expect(cfg.resolveModelTier("fast")).toBe("worker-fast");
    expect(cfg.resolveModelTier("deep")).toBe("primary-deep");
    expect(cfg.resolveModelTier("extraction")).toBeUndefined();
    expect(cfg.resolveModelTier("local")).toBeUndefined();
  });

  it("blocks write-capable subagents when parent session is in read-only mode", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-subagent-ro-"));
    tempDirs.push(dir);
    const projectAgents = join(dir, "project-agents");
    mkdirSync(projectAgents, { recursive: true });
    writeFileSync(
      join(projectAgents, "fixer.md"),
      `---
id: fixer
description: Write-capable fixer
readOnly: false
tools: [read_file]
---
Fix files.`,
    );

    const cfg = writeTempConfig(dir);
    const dummyReadTool = tool({
      name: "read_file",
      description: "read",
      inputSchema: z.object({ path: z.string() }),
      callback: () => "ok",
    });

    const registry = createSubagentRegistry(cfg, {
      knownTools: ["read_file"],
      userAgentsDir: join(dir, "missing"),
      projectAgentsDir: projectAgents,
    });

    const subagentTools = createSubagentTools({
      parent: "Hooman",
      registry,
      tools: [dummyReadTool],
      modelNames: cfg.llms.map((e) => e.name),
      createModel: () => ({}) as never,
      resolveModality: async () => null,
      resolveMetadata: async () => null,
    });

    const launchSingle = subagentTools.find(
      (t) => t.name === LAUNCH_SUBAGENT_TOOL_NAME,
    );
    const launchParallel = subagentTools.find(
      (t) => t.name === LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME,
    );
    expect(launchSingle).toBeDefined();
    expect(launchParallel).toBeDefined();

    const state = new Map<string, unknown>([[MODE_STATE_KEY, "report-only"]]);
    const fakeContext = {
      agent: {
        appState: {
          get: <T = unknown>(k: string) => state.get(k) as T,
          set: (k: string, v: unknown) => state.set(k, v),
        },
      },
    };

    const singleOut = await launchSingle!.invoke(
      { kind: "fixer", query: "Fix bug" },
      fakeContext as never,
    );
    expect(String(singleOut)).toContain("read-only 'report-only' mode");

    const parallelOut = await launchParallel!.invoke(
      { tasks: [{ kind: "fixer", query: "Fix bug" }] },
      fakeContext as never,
    );
    expect(String(parallelOut)).toContain("read-only 'report-only' mode");
  });
});
