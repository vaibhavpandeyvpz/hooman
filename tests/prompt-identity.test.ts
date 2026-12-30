import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_INSTRUCTIONS } from "../src/configure/utils.js";
import { System } from "../src/core/prompts/system.js";
import { SessionConfig } from "../src/core/session-config.js";
import { createSubagentRegistry } from "../src/core/subagents/registry.js";

test("bundled prompts and starter instructions respect the configured identity", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "prompt-identity-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Project instructions may legitimately name the product.
  t.mock.method(process, "cwd", () => dir);
  const instructions = join(dir, "instructions.md");
  await writeFile(instructions, DEFAULT_INSTRUCTIONS);
  const config = new SessionConfig(join(dir, "config.json"));
  config.update({ name: "Nova" });
  for (const mode of ["default", "exec", "acp", "daemon"] as const) {
    const system = new System(instructions, config, mode);
    await system.reload();
    assert.match(system.content, /\bNova\b/);
    assert.doesNotMatch(system.content, /\bHooman\b/);
    assert.match(system.content, /hooman-skills/);
    const registry = createSubagentRegistry(config, {
      systemPrompt: system.content,
    });
    for (const kind of registry.kinds) {
      assert.match(kind.instructions, /\bNova\b/);
      assert.doesNotMatch(kind.instructions, /\bHooman\b/);
    }
  }
});
