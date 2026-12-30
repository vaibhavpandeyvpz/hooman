import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  Agent,
  AfterInvocationEvent,
  InterventionActions,
  InterventionHandler,
  Model,
  SessionManager,
  tool,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { z } from "zod";
import { createCommandHooks } from "../src/core/agent/command-hooks.js";
import {
  hookEvents,
  loadCommandHooks,
  type CommandHook,
} from "../src/core/agent/hook-config.js";
import {
  FlatFileStorage,
  latestSnapshotPath,
} from "../src/core/sessions/flat-file-storage.js";

const command = process.execPath;

test("trust and merge rules apply per ID, preserving the last valid override", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-hooks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "project");
  const cwd = join(root, "subpackage");
  mkdirSync(join(root, ".git"), { recursive: true });
  const home = join(dir, "hooks.json");
  const warn: string[] = [];
  const rule = {
    command,
    event: "PreToolUse",
    args: ["original"],
    match: { tools: ["sample"] },
  };
  function write(path: string, hooks: object, extra: object = {}) {
    writeFileSync(path, JSON.stringify({ version: 1, hooks, ...extra }));
  }
  mkdirSync(join(root, ".hooman"));
  mkdirSync(join(cwd, ".hooman"), { recursive: true });
  write(join(root, ".hooman", "hooks.json"), {
    inherited: { args: ["project"], timeoutMs: 1000 },
    disabled: { enabled: false },
    bad: { ...rule, event: "UnknownEvent" },
    invalidBlock: { command, event: "PostToolUse", onError: "block" },
  });
  write(join(cwd, ".hooman", "hooks.json"), {
    inherited: { timeoutMs: "fast" },
    new: rule,
  });
  write(home, { inherited: rule, disabled: rule });
  const load = () =>
    loadCommandHooks(cwd, home, (message) => warn.push(message));
  assert.deepEqual(
    load().map(({ id }) => id),
    ["inherited", "disabled"],
  );
  write(home, { inherited: rule, disabled: rule }, { trustedProjects: [root] });
  const hooks = load();
  assert.deepEqual(
    hooks.map(({ id }) => id),
    ["inherited", "new"],
  );
  assert.deepEqual(hooks[0]?.args, ["project"]);
  assert.deepEqual(hooks[0]?.match, { tools: ["sample"] });
  assert.equal(hooks[0]?.timeoutMs, 1000);
  assert.ok(warn.some((message) => message.includes("bad: event")));
  assert.ok(warn.some((message) => message.includes("invalidBlock: onError")));
  assert.ok(warn.some((message) => message.includes("inherited: timeoutMs")));
});

class ToolModel extends Model {
  calls = 0;
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(): AsyncIterable<ModelStreamEvent> {
    const first = ++this.calls === 1;
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (first) {
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: "sample", toolUseId: "call-1" },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: '{"text":"private"}' },
      };
    } else {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Done" },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield {
      type: "modelMessageStopEvent",
      stopReason: first ? "toolUse" : "endTurn",
    };
  }
}

for (const mode of ["proceed", "block", "interrupt"] as const) {
  test(`command payloads and approval flow: ${mode}`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "hooman-hook-events-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const log = join(cwd, "events.jsonl");
    const sessionId = "hook-session";
    const transcriptPath = latestSnapshotPath(cwd, sessionId);
    const executable = `const fs = require('node:fs');
      const body = JSON.parse(fs.readFileSync(0, 'utf8'));
      fs.appendFileSync(process.argv[1], JSON.stringify({ ...body, snapshotExists: fs.existsSync(body.transcript) }) + '\\n');
      if (process.argv[2] === 'block' && body.event === 'PreToolUse') {
        console.log(JSON.stringify({ decision: 'block', reason: 'Blocked by test' }));
      }`;
    const hooks: CommandHook[] = hookEvents.map((event) => ({
      id: event,
      event,
      enabled: true,
      command,
      args: ["-e", executable, log, mode],
      timeoutMs: 5000,
      onError: "warn",
      includeToolInput: event === "PreToolUse",
    }));
    const warnings: string[] = [];
    const runtime = createCommandHooks(
      hooks,
      cwd,
      () => ({ sessionId, transcript: transcriptPath }),
      (message) => warnings.push(message),
    );
    assert.ok(runtime.intervention);
    let approvals = 0;
    let toolCalls = 0;
    const approval = new (class extends InterventionHandler {
      override readonly name = "test-approval";
      override beforeToolCall() {
        approvals++;
        return mode === "interrupt"
          ? InterventionActions.confirm("Approve test call?")
          : InterventionActions.proceed();
      }
    })();
    const agent = new Agent({
      model: new ToolModel(),
      printer: false,
      interventions: [runtime.intervention, approval],
      sessionManager: new SessionManager({
        sessionId,
        storage: { snapshot: new FlatFileStorage(cwd) },
      }),
      tools: [
        tool({
          name: "sample",
          description: "Sample tool",
          inputSchema: z.object({ text: z.string() }),
          callback: () => {
            toolCalls++;
            return "OK";
          },
        }),
      ],
    });
    runtime.attach(agent);
    await agent.invoke("test hook invocation");
    assert.deepEqual(warnings, []);
    assert.equal(approvals, mode === "block" ? 0 : 1);
    assert.equal(toolCalls, mode === "proceed" ? 1 : 0);
    assert.ok(existsSync(transcriptPath));
    const payloads = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const events = payloads.map(({ event }) => event);
    assert.deepEqual(events.slice(0, 3), [
      "SessionStart",
      "UserPromptSubmit",
      "PreToolUse",
    ]);
    if (mode === "interrupt") {
      assert.ok(!events.includes("Stop"));
    } else {
      assert.equal(events.at(-1), "Stop");
      assert.ok(payloads.at(-1)?.snapshotExists);
    }
    for (const payload of payloads) {
      assert.equal(payload.sessionId, sessionId);
      assert.equal(payload.transcript, transcriptPath);
      assert.equal(Object.hasOwn(payload, "transcriptPath"), false);
      assert.equal(payload.cwd, cwd);
    }
    assert.deepEqual(
      payloads.find(({ event }) => event === "PreToolUse")?.tool,
      { name: "sample", callId: "call-1", input: { text: "private" } },
    );
    if (mode !== "interrupt") {
      assert.deepEqual(
        payloads.find(({ event }) => event === "PostToolUse")?.tool,
        { name: "sample", callId: "call-1" },
      );
      assert.equal(
        payloads.find(({ event }) => event === "PostToolUse")?.outcome,
        mode === "block" ? "cancelled" : "success",
      );
    }
  });
}

test("session and prompt hooks distinguish retries, new turns and restored sessions", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "hooman-session-hooks-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const log = join(cwd, "events");
  const home = join(cwd, "hooks.json");
  const script = `const fs = require("node:fs");
    const {event} = JSON.parse(fs.readFileSync(0, "utf8"));
    fs.appendFileSync(process.argv[1], event + "\\n");`;
  const hooks = Object.fromEntries(
    ["SessionStart", "UserPromptSubmit", "Stop"].map((event) => [
      event,
      { event, command, args: ["-e", script, log] },
    ]),
  );
  writeFileSync(home, JSON.stringify({ version: 1, hooks }));
  const create = () => {
    const model = new ToolModel();
    model.calls = 1; // Respond with plain text on every turn.
    const sessionId = "shared";
    const agent = new Agent({
      model,
      printer: false,
      sessionManager: new SessionManager({
        sessionId,
        storage: { snapshot: new FlatFileStorage(cwd) },
      }),
    });
    createCommandHooks(loadCommandHooks(cwd, home), cwd, () => ({
      sessionId,
    })).attach(agent);
    return agent;
  };
  const agent = create();
  let retry = true;
  agent.addHook(AfterInvocationEvent, (event) => {
    if (retry) event.resume = "try again";
    retry = false;
  });
  await agent.invoke("first");
  await agent.invoke("second");
  await create().invoke("restored");
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
    "SessionStart",
    "UserPromptSubmit",
    "Stop",
    "UserPromptSubmit",
    "Stop",
    "UserPromptSubmit",
    "Stop",
  ]);
});

test("Strands class names are rejected as command hook events", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "hooman-hook-names-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const home = join(cwd, "hooks.json");
  const names = [
    "BeforeInvocationEvent",
    "BeforeToolCallEvent",
    "AfterToolCallEvent",
    "AfterInvocationEvent",
    "AfterToolsEvent",
    "InterruptEvent",
  ];
  const hooks = Object.fromEntries(
    names.map((event) => [event, { event, command }]),
  );
  writeFileSync(home, JSON.stringify({ version: 1, hooks }));
  const warnings: string[] = [];
  assert.deepEqual(
    loadCommandHooks(cwd, home, (message) => warnings.push(message)),
    [],
  );
  assert.equal(warnings.length, names.length);
});
