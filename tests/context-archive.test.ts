import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  Agent,
  Model,
  ZodTool,
  tool,
  type Tool,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import { z } from "zod";
import { createContext } from "../src/core/agent/index.js";
import { compactConversation } from "../src/core/agent/context-strategies.js";
import { createFilesystemTools } from "../src/core/filesystem/tools.js";
import { LazySessionManager } from "../src/core/sessions/lazy-session-manager.js";
import { FlatFileStorage } from "../src/core/sessions/flat-file-storage.js";
import {
  createShellTools,
  setTerminalBackend,
  getShellJobManager,
} from "../src/core/shell/index.js";
import { createSubagentTools } from "../src/core/subagents/tool.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { offloadedContentPath, sessionsPath } from "../src/core/utils/paths.js";

const previousHome = process.env.HOOMAN_HOME;
let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "hooman-archive-"));
  process.env.HOOMAN_HOME = home;
});
afterEach(async () => {
  if (previousHome === undefined) delete process.env.HOOMAN_HOME;
  else process.env.HOOMAN_HOME = previousHome;
  await rm(home, { recursive: true, force: true });
});

type Call = { name: string; input: object; id?: string };
class Script extends Model {
  calls: Call[] = [];
  prompts: string[] = [];
  tools: string[] = [];
  override getConfig() {
    return { contextWindowLimit: 128_000 };
  }
  override updateConfig() {}
  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.prompts.push(JSON.stringify(messages));
    this.tools = options?.toolSpecs?.map((t) => t.name) ?? [];
    const call = this.calls.shift();
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (call) {
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: call.name,
          toolUseId: call.id ?? "call-test",
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: JSON.stringify(call.input) },
      };
    } else {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "done" },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield {
      type: "modelMessageStopEvent",
      stopReason: call ? "toolUse" : "endTurn",
    };
  }
}

const original =
  "before\n".repeat(4000) + "HIDDEN_MIDDLE\n" + "after\n".repeat(4000);
const dump = tool({
  name: "dump",
  description: "Test output",
  inputSchema: z.object({}),
  callback: () => original,
});
const dumpCall = { name: "dump", input: {} };
async function make(
  session: string | undefined,
  calls: Call[] = [],
  tools: Tool[] = [dump],
) {
  const model = new Script();
  model.calls = calls;
  const { sessionManager, contextManager, plugins } = createContext(session, {
    ratio: 0.75,
    keep: 5,
  });
  const agent = new Agent({
    model,
    printer: false,
    tools,
    sessionManager,
    contextManager,
    plugins,
  });
  await agent.initialize();
  const retrieve = contextManager
    .getTools()
    .find((t) => t.name === "retrieve_context");
  assert.ok(retrieve instanceof ZodTool);
  const archive = contextManager.archive!;
  return {
    agent,
    model,
    archive,
    retrieve,
    sessionManager,
    lazy: plugins.find((p) => p instanceof LazySessionManager),
  };
}

test("session restart and fork preserve nested summary refs and independent originals", async () => {
  const source = await make("source", [dumpCall]);
  await source.agent.invoke("test");
  assert.doesNotMatch(source.model.prompts.at(-1)!, /HIDDEN_MIDDLE/);
  assert.match(source.model.prompts.at(-1)!, /\[ref: call-test\]/);
  const resumed = await make("source");
  assert.deepEqual((await resumed.archive.retrieve("call-test_0"))?.data, {
    text: original,
  });
  await resumed.agent.invoke("another turn");
  await resumed.agent.invoke("latest");
  assert.ok((await compactConversation(resumed.agent, 2)).compacted);
  const summary = /\[ref: (removed-[^\]]+)\]/.exec(
    JSON.stringify(resumed.agent.messages),
  )?.[1];
  assert.ok(summary);
  await resumed.sessionManager!.saveSnapshot({
    target: resumed.agent,
    isLatest: true,
  });
  const storage = new FlatFileStorage(sessionsPath());
  assert.ok(
    await storage.cloneLatestSnapshot({
      sourceSessionId: "source",
      targetSessionId: "fork",
    }),
  );
  await resumed.sessionManager!.deleteSession();
  const fork = await make("fork");
  assert.ok(JSON.stringify(fork.agent.messages).includes(summary));
  assert.match(
    JSON.stringify(await fork.retrieve.invoke({ reference: summary })),
    /call-test/,
  );
  assert.match(
    String(
      await fork.retrieve.invoke({
        reference: "call-test",
        line_range: { start: 4001, end: 4001 },
      }),
    ),
    /HIDDEN_MIDDLE/,
  );
  assert.deepEqual((await fork.archive.retrieve("call-test_0"))?.data, {
    text: original,
  });
});

test("a fork can cross project roots and an empty session needs no archive directory", async () => {
  const empty = await make("empty");
  await empty.sessionManager!.saveSnapshot({
    target: empty.agent,
    isLatest: true,
  });
  const source = new FlatFileStorage(sessionsPath(), offloadedContentPath());
  assert.ok(
    await source.cloneLatestSnapshot({
      sourceSessionId: "empty",
      targetSessionId: "blank",
    }),
  );
  const a = await make("source", [dumpCall]);
  await a.agent.invoke("inspect");
  await runWithCwd(home, async () => {
    const target = new FlatFileStorage(sessionsPath(), offloadedContentPath());
    assert.ok(
      await source.cloneLatestSnapshot({
        sourceSessionId: "source",
        targetSessionId: "branch",
        targetStorage: target,
      }),
    );
    const fork = await make("branch");
    assert.match(JSON.stringify(fork.agent.messages), /\[ref: call-test\]/);
    assert.deepEqual((await fork.archive.retrieve("call-test_0"))?.data, {
      text: original,
    });
  });
});

test("legacy lazy snapshots are adopted only by the matching channel", async () => {
  const storage = new FlatFileStorage(sessionsPath());
  await storage.saveSnapshot({
    location: { sessionId: "channel_a", scope: "agent", scopeId: "agent" },
    snapshotId: "latest",
    isLatest: true,
    snapshot: {
      scope: "agent",
      schemaVersion: "1.0",
      createdAt: new Date().toISOString(),
      data: {
        messages: [],
        state: { sessionId: "channel:a", previous: "legacy" },
      },
      appData: {},
    },
  });
  const a = await make(undefined);
  a.agent.appState.set("sessionId", "channel/a");
  await a.agent.invoke("unrelated");
  assert.equal(a.agent.appState.get("previous"), undefined);
  a.agent.appState.set("sessionId", "channel:a");
  await a.agent.invoke("return");
  assert.equal(a.agent.appState.get("previous"), "legacy");
});

test("lazy conversations scope retrieval and snapshots by logical id across switches and restart", async () => {
  const a = await make(undefined, [dumpCall]);
  a.agent.appState.set("sessionId", "channel:a");
  await a.agent.invoke("first session");
  a.agent.appState.set("sessionId", "channel/a");
  await a.agent.invoke("second session");
  assert.doesNotMatch(JSON.stringify(a.agent.messages), /first session/);
  await assert.rejects(
    a.retrieve.invoke({ reference: "call-test" }),
    /reference not found/,
  );
  a.agent.appState.set("sessionId", "channel:a");
  await a.agent.invoke("return");
  assert.deepEqual((await a.archive.retrieve("call-test_0"))?.data, {
    text: original,
  });
  const b = await make(undefined);
  b.agent.appState.set("sessionId", "channel:a");
  await b.agent.invoke("resume");
  assert.match(JSON.stringify(b.agent.messages), /\[ref: call-test\]/);
  assert.match(
    String(
      await b.retrieve.invoke({
        reference: "call-test",
        pattern: "HIDDEN_MIDDLE",
      }),
    ),
    /HIDDEN_MIDDLE/,
  );
});

test("reusing a deleted lazy session id does not expose old archive entries", async () => {
  const a = await make(undefined, [dumpCall]);
  a.agent.appState.set("sessionId", "chat-1");
  await a.agent.invoke("first");
  a.agent.appState.set("sessionId", "chat-2");
  a.model.calls.push(dumpCall);
  await a.agent.invoke("second");
  await a.lazy!.deleteSession("chat-1");
  assert.deepEqual((await a.archive.retrieve("call-test_0"))?.data, {
    text: original,
  });
  a.agent.appState.set("sessionId", "chat-1");
  await a.agent.invoke("new");
  assert.equal(await a.archive.retrieve("call-test_0"), null);
  assert.doesNotMatch(JSON.stringify(a.agent.messages), /call-test/);
});

test("shell archives both streams past the old limit and preserves UTF-8", async () => {
  const path = join(home, "emit.cjs");
  await writeFile(
    path,
    `process.stdout.write("α".repeat(30000)+"STDOUT_END");process.stderr.write("😀".repeat(18000)+"STDERR_END");`,
  );
  const a = await make(
    "shell",
    [{ name: "shell", input: { command: `node "${path}"` } }],
    createShellTools(),
  );
  await a.agent.invoke("run");
  const data = (await a.archive.retrieve("call-test_0"))!.data as {
    text: string;
  };
  assert.ok(data.text.includes("α".repeat(30000) + "STDOUT_END"));
  assert.ok(data.text.includes("😀".repeat(18000) + "STDERR_END"));
  assert.match(a.model.prompts.at(-1)!, /\[ref: call-test\]/);
});

test("terminal output reaches the archive before previewing and host loss is visible", async () => {
  const a = await make(
    "host",
    [{ name: "shell", input: { command: "host test" } }],
    createShellTools(),
  );
  let limit;
  setTerminalBackend(a.agent, {
    run: async (request) => {
      limit = request.outputByteLimit;
      return {
        output: original,
        truncated: true,
        exitCode: 0,
        signal: null,
        timedOut: false,
      };
    },
  });
  await a.agent.invoke("run");
  assert.equal(limit, undefined);
  const data = (await a.archive.retrieve("call-test_0"))!.data as {
    text: string;
  };
  assert.ok(data.text.endsWith(original));
  assert.match(data.text, /truncated by terminal host/);
});

test("background snapshots include spilled output unless a tail is requested", async () => {
  const { agent } = await make("jobs");
  const manager = getShellJobManager(agent);
  const snap = await manager.start({
    command: process.execPath,
    args: ["-e", "process.stdout.write('a'.repeat(250000)+'\\nlast')"],
    description: "test",
    cwd: home,
  });
  assert.equal(snap.output.length, 250005);
  assert.equal(snap.truncated, false);
  assert.equal(
    (await manager.output(snap.jobId, { tailLines: 1 })).output,
    "last",
  );
});

test("large JS and TS reads show syntax-aware signatures with retrievable bodies", async () => {
  const path = join(home, "example.ts");
  const code = `class Check {
  async run<T>(item: T): Promise<T> { /* ${"x".repeat(14000)} */ return item; }
}
export const middle = (n: number) => n + 12345;
export function finish(value: string) { /* ${"z".repeat(14000)} */ return value; }`;
  await writeFile(path, code);
  const js = join(home, "file.js");
  await writeFile(
    js,
    `export function example(a) { return "${"x".repeat(25000)}"; }`,
  );
  const a = await make(
    "code",
    [
      { name: "read_file", input: { path } },
      {
        name: "read_multiple_files",
        id: "multiple",
        input: { paths: [js, path] },
      },
    ],
    createFilesystemTools(),
  );
  await a.agent.invoke("inspect");
  const prompt = a.model.prompts.at(-1)!;
  assert.match(prompt, /\[Check\] async run<T>\(item: T\): Promise<T>/);
  assert.match(prompt, /export const middle = \(n: number\) =>/);
  assert.match(prompt, /export function example\(a\)/);
  assert.doesNotMatch(prompt, /n \+ 12345|xxxxx|zzzzz/);
  assert.match(prompt, /\[ref: multiple\]/);
  assert.deepEqual((await a.archive.retrieve("call-test_0"))?.data, {
    text: code,
  });
  assert.match(
    String(
      await a.retrieve.invoke({ reference: "multiple", pattern: "12345" }),
    ),
    /12345/,
  );
});

test("invalid source keeps the regular preview and full archive entry", async () => {
  const path = join(home, "broken.ts");
  const code = `function broken( { /* ${"x".repeat(30000)} */`;
  await writeFile(path, code);
  const a = await make(
    "broken",
    [{ name: "read_file", input: { path } }],
    createFilesystemTools(),
  );
  await a.agent.invoke("inspect");
  assert.match(a.model.prompts.at(-1)!, /function broken/);
  assert.doesNotMatch(a.model.prompts.at(-1)!, /Code signatures/);
  assert.deepEqual((await a.archive.retrieve("call-test_0"))?.data, {
    text: code,
  });
});

test("subagents offload large tools, retrieve their own originals and isolate sibling and parent archives", async () => {
  const kind = {
    id: "inspect",
    name: "Inspect",
    description: "Test",
    instructions: "Inspect",
    allowedTools: ["dump"],
    readOnly: true,
    inherit: false,
    promptPath: "test",
  } as const;
  const children: Script[] = [];
  const launch = createSubagentTools({
    parent: "test",
    registry: { kinds: [kind], byId: new Map([[kind.id, kind]]) },
    tools: [dump],
    modelNames: [],
    resolveMetadata: async () => null,
    resolveModality: async () => null,
    createModel: () => {
      const model = new Script();
      if (!children.length) model.calls.push(dumpCall);
      model.calls.push({
        name: "retrieve_context",
        id: "retrieve",
        input: { reference: "call-test", pattern: "HIDDEN_MIDDLE" },
      });
      children.push(model);
      return model;
    },
  });
  const call = {
    name: "launch_subagent",
    input: { kind: "inspect", query: "test" },
  };
  const a = await make(
    "parent",
    [
      { ...call, id: "first" },
      { ...call, id: "second" },
    ],
    launch,
  );
  await a.agent.invoke("delegate");
  assert.equal(children.length, 2);
  assert.ok(children[0]!.tools.includes("retrieve_context"));
  assert.match(children[0]!.prompts[1]!, /\[ref: call-test\]/);
  assert.doesNotMatch(children[0]!.prompts[1]!, /HIDDEN_MIDDLE/);
  assert.match(children[0]!.prompts.at(-1)!, /1 match for/);
  assert.match(children[1]!.prompts.at(-1)!, /reference not found/);
  assert.equal(await a.archive.retrieve("call-test_0"), null);
});
