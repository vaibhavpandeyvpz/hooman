import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_INSTRUCTIONS } from "../src/configure/utils.js";
import { System } from "../src/core/prompts/system.js";
import { SessionConfig } from "../src/core/session-config.js";
import { createSubagentRegistry } from "../src/core/subagents/registry.js";

const trailer =
  "Co-authored-by: Hooman <375527393+hooman-agent@users.noreply.github.com>";
const footer =
  "Generated with [Hooman](https://github.com/vaibhavpandeyvpz/hooman)";

function assertConfiguredIdentity(prompt: string) {
  assert.match(prompt, /\bNova\b/);
  // Only the fixed GitHub credits may name the product when the agent is renamed.
  assert.doesNotMatch(
    prompt.replace(trailer, "").replace(footer, ""),
    /\bHooman\b/,
  );
}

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
    assert.ok(system.content.includes(`--trailer "${trailer}"`));
    assert.ok(system.content.includes(footer));
    assertConfiguredIdentity(system.content);
    assert.match(system.content, /hooman-skills/);
    const registry = createSubagentRegistry(config, {
      systemPrompt: system.content,
    });
    for (const kind of registry.kinds) {
      assertConfiguredIdentity(kind.instructions);
    }
  }
});
