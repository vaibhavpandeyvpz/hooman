import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  Agent,
  Model,
  tool,
  type Message,
  type StreamOptions,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { z } from "zod";
import {
  createSubagentTools,
  listSubagents,
  steerSubagent,
  stopSubagent,
  subscribeSubagents,
} from "../src/core/subagents/index.js";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { PrefixedMcpTool } from "../src/core/mcp/prefixed-mcp-tool.js";
import { subagentMessages } from "../src/core/subagents/transcript.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";

type Call = { name: string; id: string; input: Record<string, string> };
class Script extends Model {
  prompts: string[] = [];
  tools: string[] = [];
  constructor(
    private readonly reply: (
      turn: number,
      signal?: AbortSignal,
    ) => Promise<Call | string>,
  ) {
    super();
  }
  override getConfig() {
    return { contextWindowLimit: 128000 };
  }
  override updateConfig() {}
  override async *stream(
    messages: Message[],
    opts?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.prompts.push(JSON.stringify(messages));
    this.tools = opts?.toolSpecs?.map((t) => t.name) ?? [];
    const result = await this.reply(this.prompts.length, opts?.cancelSignal);
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (typeof result === "string") {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "reasoningContentDelta", text: "Checking evidence" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: result },
      };
    } else {
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: result.name,
          toolUseId: result.id,
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify(result.input),
        },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield {
      type: "modelMessageStopEvent",
      stopReason: typeof result === "string" ? "endTurn" : "toolUse",
    };
  }
}

const launch = (id: string) => ({
  name: "launch_subagent",
  id,
  input: { kind: "research", query: "Inspect " + id },
});
const kind = {
  id: "research",
  name: "Research",
  instructions: "Inspect",
  description: "Test",
  allowedTools: [],
  readOnly: true,
  inherit: false,
  promptPath: "test",
} as const;
function setup(
  t: TestContext,
  parent: Script,
  children: Script[],
  extra: PrefixedMcpTool[] = [],
  approvals: string[] = [],
) {
  const home = mkdtempSync(join(tmpdir(), "hooman-runs-"));
  const previous = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const tools = createSubagentTools({
    parent: "parent",
    registry: { kinds: [kind], byId: new Map([[kind.id, kind]]) },
    tools: [],
    modelNames: [],
    resolveModality: async () => null,
    resolveMetadata: async () => null,
    createModel: () => children.shift()!,
    approval: new HoomanToolApprovalIntervention({
      ask: async (request) => {
        approvals.push(request.toolName);
        return "allow";
      },
    }),
  });
  const agent = new Agent({
    model: parent,
    tools: [...tools, ...extra],
    printer: false,
    backgroundTasks: { always: ["launch_subagent"], never: ["*"] },
  });
  return {
    agent,
    invoke: () => runWithCwd(home, () => agent.invoke("delegate")),
  };
}

test("read-only transcripts pair concurrent results by call ID and keep steering in order", () => {
  const messages = subagentMessages({
    id: "task",
    toolUseId: "launch",
    kind: "research",
    name: "Research",
    query: "Review both files",
    status: "completed",
    startedAt: 1,
    finishedAt: 8,
    thinkingTokens: 0,
    truncated: false,
    entries: [
      {
        type: "call",
        tool: "read_file",
        toolUseId: "a",
        text: "a.ts",
        at: 2,
        id: 1,
      },
      {
        type: "call",
        tool: "read_file",
        toolUseId: "b",
        text: "b.ts",
        at: 3,
        id: 2,
      },
      {
        type: "result",
        tool: "read_file",
        toolUseId: "b",
        text: "file B",
        at: 4,
        id: 3,
      },
      { type: "steering", text: "Check C too", at: 5, id: 4 },
      {
        type: "error",
        tool: "read_file",
        toolUseId: "a",
        text: "missing",
        at: 6,
        id: 5,
      },
      { type: "output", text: "Findings", at: 7, id: 6 },
    ],
  });
  assert.deepEqual(
    messages.map((message) => [message.role, message.text, message.result]),
    [
      ["user", "Review both files", undefined],
      ["tool", "a.ts", "missing"],
      ["tool", "b.ts", "file B"],
      ["user", "Check C too", undefined],
      ["assistant", "Findings", undefined],
    ],
  );
  assert.equal(messages[1]?.failed, true);
  assert.equal(messages[2]?.finishedAt, 4);
});

test(
  "background dispatch, parent steering and automatic result delivery use the same task ID",
  { timeout: 15000 },
  async (t) => {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const child = new Script(async (turn) => {
      started.resolve();
      if (turn === 1) await gate.promise;
      return turn === 1 ? "outdated" : "updated findings";
    });
    const parent: Script = new Script(async (turn) => {
      if (turn === 1) return launch("first");
      if (turn === 2) {
        await started.promise;
        const id = /Task ID: ([a-f0-9-]+)/.exec(parent.prompts[1]!)?.[1];
        assert.ok(id, parent.prompts[1]);
        return {
          name: "steer_subagent",
          id: "nudge",
          input: { id, message: "Check the second file" },
        };
      }
      gate.resolve();
      return "parent answer";
    });
    const { agent, invoke } = setup(t, parent, [child]);
    const updates: string[] = [];
    const off = subscribeSubagents(agent, (run) => updates.push(run.status));
    await invoke();
    off();
    const run = listSubagents(agent)[0]!;
    assert.ok(parent.prompts[1]!.includes("Task ID: " + run.id));
    assert.match(parent.prompts.at(-1)!, /updated findings/);
    assert.match(child.prompts.at(-1)!, /parent agent updated your assignment/);
    assert.match(child.prompts.at(-1)!, /Check the second file/);
    assert.ok(run.entries.some((entry) => entry.type === "steering"));
    assert.ok(run.thinkingTokens > 0);
    assert.equal(run.status, "completed");
    assert.equal(updates[0], "running");
    assert.equal(updates.at(-1), "completed");
    assert.equal(steerSubagent(agent, run.id, "too late"), false);
  },
);

test(
  "stopping one child does not interrupt its parent or sibling",
  { timeout: 15000 },
  async (t) => {
    const started = Promise.withResolvers<void>();
    const first = new Script(async (_turn, signal) => {
      started.resolve();
      await new Promise<void>((resolve) =>
        signal!.addEventListener("abort", () => resolve(), { once: true }),
      );
      return "cancelled";
    });
    const sibling = new Script(async () => "sibling findings");
    const parent: Script = new Script(async (turn) => {
      if (turn === 1) return launch("first");
      if (turn === 2) return launch("second");
      if (turn === 3) {
        await started.promise;
        const id = listSubagents(agent)[0]!.id;
        assert.equal(stopSubagent({}, id), false);
        assert.equal(stopSubagent(agent, id), true);
        assert.equal(stopSubagent(agent, id), false);
      }
      return "parent completed";
    });
    const { agent, invoke } = setup(t, parent, [first, sibling]);
    await invoke();
    assert.deepEqual(
      listSubagents(agent).map((r) => r.status),
      ["stopped", "completed"],
    );
    assert.match(parent.prompts.at(-1)!, /sibling findings/);
    assert.match(parent.prompts.at(-1)!, /was stopped/);
  },
);

test("child uses the parent's activated read-only MCP tool with approval, and streams its call and result", async (t) => {
  const calls: string[] = [];
  const approvals: string[] = [];
  const make = (name: string, readOnly: boolean) =>
    new PrefixedMcpTool(
      "docs",
      tool({
        name,
        description: "test",
        inputSchema: z.object({}),
        callback: () => {
          calls.push(name);
          return "search result";
        },
      }),
      readOnly,
    );
  const read = make("lookup", true);
  const write = make("publish", false);
  const parent = new Script(async (turn) =>
    turn === 1 ? launch("inspect") : "done",
  );
  const child = new Script(async (turn) =>
    turn === 1 ? { name: read.name, id: "search", input: {} } : "findings",
  );
  const { agent, invoke } = setup(t, parent, [child], [read, write], approvals);
  await invoke();
  const run = listSubagents(agent)[0]!;
  assert.deepEqual(approvals, [read.name]);
  assert.deepEqual(calls, ["lookup"]);
  assert.ok(child.tools.includes(read.name));
  assert.ok(!child.tools.includes(write.name));
  assert.ok(!child.tools.includes("launch_subagent"));
  assert.ok(run.entries.some((e) => e.type === "call" && e.tool === read.name));
  assert.ok(
    run.entries.some((e) => e.type === "result" && e.text === "search result"),
  );
  assert.ok(
    run.entries.some((e) => e.type === "output" && e.text === "findings"),
  );
});
