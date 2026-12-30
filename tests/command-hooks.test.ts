import assert from "node:assert/strict";
import {
  realpathSync,
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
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
import { CommandHooks } from "../src/core/agent/command-hooks.js";
import {
  hookEvents,
  loadCommandHooks,
  parseHookResult,
} from "../src/core/agent/hook-config.js";
import { FlatFileStorage } from "../src/core/sessions/flat-file-storage.js";
import {
  isProjectTrusted,
  projectId,
  projectRegistryPath,
  resetProjectRegistryCache,
} from "../src/core/utils/project-registry.js";
import { loadPlugin } from "../src/core/plugins/loader.js";
import schema from "../src/core/plugins/schemas/hooks.schema.json" with { type: "json" };

const command = "node";
const namespace = "com.vaibhavpandey.hooman";
const $schema = schema.$id;
function setup(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hooman-hooks-")));
  const previous = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
    resetProjectRegistryCache();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "project");
  const cwd = join(root, "sub");
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, ".hooman"));
  mkdirSync(join(cwd, ".hooman"), { recursive: true });
  const home = join(dir, "hooks.json");
  const write = (path: string, hooks: object) =>
    writeFileSync(path, JSON.stringify({ $schema, hooks }));
  return { dir, root, cwd, home, write };
}

test("project hooks require explicit registry trust and append in root-to-cwd order", (t) => {
  const { cwd, root, home, write } = setup(t);
  const path = projectRegistryPath();
  const id = projectId(cwd);
  const read = () => JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(read().projects[root], { id, trusted: false });
  const trust = (trusted: unknown) =>
    writeFileSync(
      path,
      JSON.stringify({ projects: { [root]: { id, trusted } } }),
    );
  const rules = (label: string) => ({ Stop: [{ command, args: [label] }] });
  write(home, rules("home"));
  write(join(root, ".hooman", "hooks.json"), rules("root"));
  write(join(cwd, ".hooman", "hooks.json"), rules("sub"));
  writeFileSync(
    join(root, ".hooman", "projects.json"),
    JSON.stringify({ projects: { [root]: { id, trusted: true } } }),
  );
  const loaded = () => loadCommandHooks(cwd).map((h) => h.args[0]);
  assert.deepEqual(loaded(), ["home"]);
  trust("true");
  assert.deepEqual(loaded(), ["home"]);
  trust(true);
  assert.deepEqual(loaded(), ["home", "root", "sub"]);
  projectId(join(root, ".."));
  assert.deepEqual(read().projects[root], { id, trusted: true });
  trust(false);
  assert.deepEqual(loaded(), ["home"]);
  assert.equal(projectId(root), id);
});

test("upgrading UUID-only project records preserves storage and never grants trust", (t) => {
  const { root, cwd } = setup(t);
  const id = "139515e2-e1f9-452a-b93a-ef52221800c5";
  writeFileSync(
    projectRegistryPath(),
    JSON.stringify({ projects: { [root]: id } }),
  );
  assert.equal(projectId(cwd), id);
  assert.equal(isProjectTrusted(root), false);
  assert.deepEqual(
    JSON.parse(readFileSync(projectRegistryPath(), "utf8")).projects[root],
    { id, trusted: false },
  );
});

test("symlinks cannot pull hook commands or project configuration outside their roots", (t) => {
  const { dir, root, cwd, write } = setup(t);
  const id = projectId(cwd);
  writeFileSync(
    projectRegistryPath(),
    JSON.stringify({ projects: { [root]: { id, trusted: true } } }),
  );
  const outside = join(dir, "outside");
  mkdirSync(outside);
  write(join(outside, "hooks.json"), { Stop: [{ command }] });
  const link = join(cwd, ".hooman", "external");
  symlinkSync(outside, link, "junction");
  write(join(cwd, ".hooman", "hooks.json"), {
    Stop: [{ command: "./../escape" }, { command: "./external/hooks.json" }],
  });
  rmSync(join(root, ".hooman"), { recursive: true });
  symlinkSync(outside, join(root, ".hooman"), "junction");
  const warnings: string[] = [];
  assert.deepEqual(
    loadCommandHooks(cwd, (m) => warnings.push(m)),
    [],
  );
  assert.equal(warnings.length, 3);
});

test("invalid documents and closed handlers are rejected independently", (t) => {
  const { home, cwd, write } = setup(t);
  const warnings: string[] = [];
  const load = () => loadCommandHooks(cwd, (m) => warnings.push(m));
  for (const data of [
    { version: 1, hooks: { rule: { event: "Stop", command } } },
    { hooks: {} },
    { $schema, hooks: {}, trustedProjects: [cwd] },
    { $schema: "wrong", hooks: {} },
  ]) {
    writeFileSync(home, JSON.stringify(data));
    assert.deepEqual(load(), []);
  }
  assert.equal(warnings.length, 4);
  write(home, {
    BeforeInvocationEvent: [{ command }],
    UserPromptSubmit: [],
    SessionStart: { command },
    Stop: [
      { command: "node --check" },
      { command: process.execPath },
      { command, timeoutMs: 1 },
      { command, extensions: { [namespace]: { onError: "block" } } },
      { command, extensions: { [namespace]: { enabled: false } } },
    ],
    PreToolUse: [
      {
        command,
        extensions: {
          [namespace]: { match: { tools: ["sample"] }, timeoutMs: 1234 },
          "org.example": { anything: 1 },
        },
      },
    ],
  });
  const hooks = load();
  assert.equal(warnings.length, 11);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0]?.timeoutMs, 1234);
  assert.deepEqual(hooks[0]?.tools, ["sample"]);
  for (const decision of ["proceed", "block"])
    assert.throws(() =>
      parseHookResult("PreToolUse", JSON.stringify({ decision })),
    );
  assert.throws(() =>
    parseHookResult(
      "Stop",
      '{"decision":"continue","reason":"more","extra":true}',
    ),
  );
  assert.equal(parseHookResult("Stop", "  "), undefined);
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

for (const mode of ["proceed", "deny", "interrupt", "failure"] as const) {
  test(`portable command payloads and approval flow: ${mode}`, async (t) => {
    const { dir, cwd, home, write } = setup(t);
    const log = join(dir, "events");
    const sessionId = "hook-session";
    const script = `const fs = require("node:fs");
      const body=JSON.parse(fs.readFileSync(0,"utf8"));
      fs.appendFileSync("events",JSON.stringify(body)+"\\n");
      if(body.hook_event_name==="PreToolUse"){
        if(process.argv[1]==="deny")console.log(JSON.stringify({decision:"deny",reason:"Blocked by test"}));
        if(process.argv[1]==="failure")console.log("invalid");
      }`;
    const hooks: Record<string, object[]> = Object.fromEntries(
      hookEvents.map((event) => [
        event,
        [{ command, args: ["-e", script, mode] }],
      ]),
    );
    hooks.PreToolUse = [
      {
        command,
        args: ["-e", script, mode],
        extensions: {
          [namespace]: { onError: "block", match: { tools: ["sample"] } },
        },
      },
      {
        command,
        args: ["-e", "process.exit(1)"],
        extensions: { [namespace]: { match: { tools: ["other"] } } },
      },
    ];
    write(home, hooks);
    const warnings: string[] = [];
    const tools = [
      tool({
        name: "sample",
        description: "Sample tool",
        inputSchema: z.object({ text: z.string() }),
        callback: () => {
          toolCalls++;
          return "OK";
        },
      }),
    ];
    let approvals = 0,
      toolCalls = 0;
    const approval = new (class extends InterventionHandler {
      override readonly name = "test-approval";
      override beforeToolCall() {
        approvals++;
        return mode === "interrupt"
          ? InterventionActions.confirm("Approve test call?")
          : InterventionActions.proceed();
      }
    })();
    const runtime = new CommandHooks(
      loadCommandHooks(cwd),
      cwd,
      () => sessionId,
      tools,
      (m) => warnings.push(m),
    );
    const agent = new Agent({
      model: new ToolModel(),
      printer: false,
      tools,
      plugins: [runtime],
      interventions: [runtime, approval],
    });
    await agent.invoke("test hook invocation");
    assert.equal(warnings.length, mode === "failure" ? 1 : 0);
    assert.equal(approvals, mode === "deny" || mode === "failure" ? 0 : 1);
    assert.equal(toolCalls, mode === "proceed" ? 1 : 0);
    const events = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    for (const payload of events) {
      assert.equal(payload.session_id, sessionId);
      assert.equal(payload.cwd, cwd);
      assert.ok(
        !(
          "version" in payload ||
          "hookId" in payload ||
          "transcript" in payload
        ),
      );
    }
    const get = (name: string) =>
      events.find((e) => e.hook_event_name === name);
    assert.ok(get("SessionStart"));
    assert.equal(get("UserPromptSubmit").prompt, "test hook invocation");
    assert.deepEqual(get("PreToolUse").tool_input, { text: "private" });
    assert.equal(get("PreToolUse").tool_use_id, "call-1");
    assert.equal(!!get("PostToolUse"), mode === "proceed");
    assert.equal(!!get("Stop"), mode !== "interrupt");
  });
}

test("local and plugin hooks share the same input and denial wins", async (t) => {
  const { dir, root, cwd, home, write } = setup(t);
  writeFileSync(
    join(root, "plugin.json"),
    JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
      name: "demo",
    }),
  );
  const handler = (decision: string) => ({
    command,
    args: [
      "-e",
      `const fs=require("node:fs");
    fs.writeFileSync("event",fs.readFileSync(0));
    console.log(JSON.stringify(${JSON.stringify(decision === "deny" ? { decision, reason: "local denial" } : { decision })}))`,
    ],
  });
  write(home, { PreToolUse: [handler("deny")] });
  write(join(root, "hooks.json"), { PreToolUse: [handler("allow")] });
  const handlers = [...loadCommandHooks(cwd), ...loadPlugin(root).handlers];
  let ran = false;
  const tools = [
    tool({
      name: "sample",
      description: "tool",
      inputSchema: z.object({ text: z.string() }),
      callback: () => {
        ran = true;
        return "oops";
      },
    }),
  ];
  const runtime = new CommandHooks(handlers, cwd, () => undefined, tools);
  const agent = new Agent({
    model: new ToolModel(),
    printer: false,
    tools,
    plugins: [runtime],
    interventions: [runtime],
  });
  await agent.invoke("test");
  assert.equal(ran, false);
  assert.match(JSON.stringify(agent.messages), /local denial/);
  assert.equal(
    readFileSync(join(dir, "event"), "utf8"),
    readFileSync(join(root, "event"), "utf8"),
  );
});

test("session and prompt hooks distinguish retries, new turns and restored sessions", async (t) => {
  const { cwd, home, write } = setup(t);
  const log = join(cwd, "events");
  const script = `const fs = require("node:fs");
    const {hook_event_name:event} = JSON.parse(fs.readFileSync(0, "utf8"));
    fs.appendFileSync(process.argv[1], event + "\\n");`;
  const hooks = Object.fromEntries(
    ["SessionStart", "UserPromptSubmit", "Stop"].map((event) => [
      event,
      [{ command, args: ["-e", script, log] }],
    ]),
  );
  write(home, hooks);
  const create = () => {
    const model = new ToolModel();
    model.calls = 1; // Respond with plain text on every turn.
    const sessionId = "shared";
    const runtime = new CommandHooks(
      loadCommandHooks(cwd),
      cwd,
      () => sessionId,
      [],
    );
    const agent = new Agent({
      plugins: [runtime],
      interventions: [runtime],
      model,
      printer: false,
      sessionManager: new SessionManager({
        sessionId,
        storage: { snapshot: new FlatFileStorage(cwd) },
      }),
    });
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
    "UserPromptSubmit",
    "SessionStart",
    "Stop",
    "UserPromptSubmit",
    "Stop",
    "UserPromptSubmit",
    "Stop",
  ]);
});
