import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  expandHarnessPromptCommand,
  HARNESS_SLASH_COMMANDS,
  isHarnessControlCommand,
  runHarnessControlCommand,
  stopActiveConsole,
} from "../src/core/commands/index.js";
import {
  ACP_SLASH_COMMANDS,
  parseAcpSlashCommand,
} from "../src/acp/commands.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await stopActiveConsole();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("in-harness slash commands across CLI & ACP", () => {
  it("registers all harness slash commands in ACP_SLASH_COMMANDS and parses them", () => {
    const names = new Set(ACP_SLASH_COMMANDS.map((c) => c.name));
    for (const cmd of HARNESS_SLASH_COMMANDS) {
      expect(names.has(cmd.name)).toBe(true);
    }
    expect(parseAcpSlashCommand("/console 4173")).toEqual({
      name: "console",
      args: "4173",
    });
    expect(parseAcpSlashCommand("/init-org Acme ops")).toEqual({
      name: "init-org",
      args: "Acme ops",
    });
    expect(parseAcpSlashCommand("/compound focus on auth")).toEqual({
      name: "compound",
      args: "focus on auth",
    });
  });

  it("expands /compound, /pre-pr-check, and /brief prompt commands", () => {
    expect(expandHarnessPromptCommand("compound", "hooks")).toContain(
      "hooman-compound",
    );
    expect(expandHarnessPromptCommand("compound", "hooks")).toContain("hooks");
    expect(expandHarnessPromptCommand("pre-pr-check", "")).toContain(
      "hooman-pre-pr-check",
    );
    expect(expandHarnessPromptCommand("brief", "Q4")).toContain(
      "hooman-operator",
    );
    expect(expandHarnessPromptCommand("console", "")).toBeNull();
  });

  it("executes /init-org, /hooks, /pack, /knowledge, and /console inline inside the harness", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-cmd-"));
    tempDirs.push(dir);

    expect(isHarnessControlCommand("init-org")).toBe(true);
    const initOut = await runHarnessControlCommand("init-org", "Acme full", {
      cwd: dir,
      openBrowser: false,
    });
    expect(initOut).toContain("Initialized **Acme**");

    const hooksStatus = await runHarnessControlCommand("hooks", "status", {
      cwd: dir,
      openBrowser: false,
    });
    expect(hooksStatus).toContain("Lifecycle hooks status:");

    const packList = await runHarnessControlCommand("pack", "list", {
      cwd: dir,
      openBrowser: false,
    });
    expect(packList).toContain("No packs installed");

    const mcpGuide = await runHarnessControlCommand("knowledge", "mcp", {
      cwd: dir,
      openBrowser: false,
    });
    expect(mcpGuide).toContain('"hooman-knowledge"');

    // Also verify /hooks trust works on an existing hooks.json
    mkdirSync(join(dir, ".hooman"), { recursive: true });
    writeFileSync(join(dir, ".hooman", "hooks.json"), "{}\n");
    const trustedOut = await runHarnessControlCommand("hooks", "trust", {
      cwd: dir,
      openBrowser: false,
    });
    expect(trustedOut).toContain("Trusted");

    // Start & stop /console on ephemeral port 0
    const started = await runHarnessControlCommand("console", "0", {
      cwd: dir,
      openBrowser: false,
    });
    expect(started).toContain("http://127.0.0.1:");
    const stopped = await runHarnessControlCommand("console", "stop", {
      cwd: dir,
      openBrowser: false,
    });
    expect(stopped).toContain("Stopped");
  });
});
