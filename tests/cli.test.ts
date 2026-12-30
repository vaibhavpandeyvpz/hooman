import assert from "node:assert/strict";
import { test } from "node:test";
import { createProgram } from "../src/cli/index.js";

test("the CLI registers independent command namespaces without running them", async () => {
  const program = await createProgram("cli.js");
  assert.equal(program.name(), "hooman");
  const commands = new Map(
    program.commands.map((command) => [command.name(), command]),
  );
  assert.deepEqual(
    [...commands.keys()],
    [
      "exec",
      "chat",
      "passwd",
      "secret",
      "sessions",
      "config",
      "setup",
      "daemon",
      "mcp",
      "plugin",
      "project",
      "acp",
    ],
  );
  for (const name of ["passwd", "secret"]) {
    assert.deepEqual(
      commands.get(name)?.commands.map((command) => command.name()),
      ["list", "search", "create", "update", "get", "delete"],
    );
  }
  assert.deepEqual(
    commands.get("project")?.commands.map((command) => command.name()),
    ["trust"],
  );
  assert.deepEqual(
    commands.get("mcp")?.commands.map((command) => command.name()),
    ["auth", "logout", "status"],
  );
  assert.deepEqual(
    commands.get("plugin")?.commands.map((command) => command.name()),
    [
      "validate",
      "list",
      "info",
      "install",
      "update",
      "enable",
      "disable",
      "uninstall",
    ],
  );
});

test("agent commands share bootstrap options without leaking interactive flags to daemon", async () => {
  const program = await createProgram("cli.js");
  for (const name of ["exec", "chat", "daemon"]) {
    const command = program.commands.find(
      (candidate) => candidate.name() === name,
    )!;
    const flags = command.options.map((option) => option.long);
    for (const flag of [
      "--mode",
      "--session",
      "--model",
      "--goal",
      "--effort",
      "--yolo",
    ]) {
      assert.ok(flags.includes(flag));
    }
    assert.equal(flags.includes("--continue"), name !== "daemon");
    assert.equal(flags.includes("--no-dashboard"), name === "daemon");
  }
  const chat = program.commands.find((command) => command.name() === "chat")!;
  let called = false;
  chat.action((prompt, options) => {
    called = true;
    assert.equal(prompt, "hello");
    assert.equal(options.mode, "agent");
    assert.equal(options.goal, "greet me");
    assert.equal(options.continue, true);
    assert.equal(program.opts().quiet, true);
  });
  await program.parseAsync(
    ["--quiet", "chat", "-C", "hello", "--goal", "greet me"],
    {
      from: "user",
    },
  );
  assert.ok(called);
  assert.equal((await createProgram("cli.js")).opts().quiet, undefined);
});
