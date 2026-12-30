import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Agent, type ToolContext } from "@strands-agents/sdk";
import { Config } from "../src/core/config.js";
import {
  createSubagentRegistry,
  parseSubagentDefinition,
} from "../src/core/subagents/registry.js";
import { createFetchTools } from "../src/core/tools/fetch.js";

const definition = `---
name: Review Helper
description: Checks a change for regressions.
inherit: true
readOnly: true
---

Review the change for {{name}}.`;

function parse(source: string) {
  return parseSubagentDefinition(
    "review-helper.md",
    source,
    { name: "Nova" },
    "Parent",
  );
}

test("the filename sets the kind and only the rendered body becomes instructions", () => {
  const kind = parse(definition);
  assert.equal(kind.id, "review-helper");
  assert.equal(kind.name, "Review Helper");
  assert.equal(
    kind.instructions,
    "Parent\n\n---\n\nReview the change for Nova.",
  );
  assert.equal(
    parse(definition.replace("inherit: true", "inherit: false")).instructions,
    "Review the change for Nova.",
  );
});

test("incomplete, unsupported or empty definitions identify the offending file", () => {
  for (const invalid of [
    "Body without frontmatter.",
    definition.replace("inherit:", "inheritBasePrompt:"),
    definition.replace("readOnly: true", "readOnly: false"),
    definition.replace("name: Review Helper", "name: ''"),
    definition.replace("description:", "summary:"),
    definition.replace("Review the change for {{name}}.", "{{missing}}"),
  ])
    assert.throws(() => parse(invalid), /agents\/review-helper\.md/);
});

test("all built-ins inherit the parent prompt and use only enabled read-only tools", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "subagents-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = new Config(join(dir, "config.json"));
  const registry = createSubagentRegistry(config, {
    knownTools: ["read_file", "shell", "edit_file", "think", "launch_subagent"],
    systemPrompt: "Parent",
  });
  assert.deepEqual(
    [...registry.byId.keys()],
    ["code-review", "design-review", "quality-analyst", "research"],
  );
  for (const kind of registry.kinds) {
    assert.equal(kind.readOnly, true);
    assert.deepEqual(kind.allowedTools, ["read_file", "think"]);
    assert.match(kind.instructions, /^Parent\n\n---\n\n## /);
  }
});

test("read-only subagents cannot save a download", async () => {
  const agent = new Agent({
    printer: false,
    appState: { "hooman.subagentKind": "research" },
  });
  const input = { url: "https://example.invalid", save_as: "file" };
  const context: ToolContext = {
    agent,
    cancelSignal: agent.cancelSignal,
    invocationState: {},
    toolUse: { name: "fetch", toolUseId: "test", input },
    interrupt: () => assert.fail("Unexpected interrupt"),
  };
  await assert.rejects(
    createFetchTools()[0]!.invoke(input, context),
    /Read-only subagents/,
  );
});
