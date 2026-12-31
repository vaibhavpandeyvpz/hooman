import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { ToolVisibilityIntervention } from "../src/core/agent/tool-visibility-plugin.js";
import { setYoloEnabled } from "../src/core/state/yolo.js";
import { setSessionMode } from "../src/core/state/session-mode.js";
import { sideTurn } from "../src/core/side/context.js";
import { subscribeSubagentUsage } from "../src/core/subagents/usage.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  Agent,
  Model,
  Message,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
  tool,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import { z } from "zod";
import { Skill } from "@strands-agents/sdk/vended-plugins/skills";
import { bootstrap } from "../src/core/index.js";
import { modelProviders } from "../src/core/models/index.js";
import { activateMcpTool } from "../src/core/state/active-mcp-tools.js";
import { PrefixedMcpTool } from "../src/core/mcp/prefixed-mcp-tool.js";
import {
  registerSideChat,
  sideChat,
  stableHistory,
} from "../src/core/side/chat.js";
import { sideQuestion, handoffText } from "../src/core/side/types.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";

class Fixture extends Model {
  requests: {
    messages: { content: unknown[] }[];
    specs: string;
    system: string;
    dynamic: number;
  }[] = [];
  action?: string;
  input = { path: "session.ts" } as Record<string, string>;
  block?: () => Promise<void>;
  afterDelta?: () => Promise<void>;
  getConfig() {
    return { contextWindowLimit: 131072 };
  }
  updateConfig() {}
  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.requests.push({
      messages: JSON.parse(JSON.stringify(messages)),
      dynamic: options?.dynamicTrailingBlocks ?? 0,
      specs: JSON.stringify(options?.toolSpecs),
      system: JSON.stringify(options?.systemPrompt),
    });
    await this.block?.();
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (this.action && options?.toolSpecs?.length) {
      const name = this.action;
      this.action = undefined;
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name, toolUseId: name },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: JSON.stringify(this.input) },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
      return;
    }
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: "Answer " + this.requests.length },
    };
    yield { type: "modelContentBlockStopEvent" };
    await this.afterDelta?.();
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
    yield {
      type: "modelMetadataEvent",
      usage: {
        inputTokens: 10,
        outputTokens: 2,
        cacheReadInputTokens: this.requests.length * 100,
        totalTokens: this.requests.length * 100 + 12,
      },
    };
  }
}
test("side command and handoff are explicit", () => {
  assert.equal(sideQuestion("/side"), "");
  assert.equal(sideQuestion(" /SIDE why\nnow? "), "why\nnow?");
  assert.equal(sideQuestion("/sideways"), undefined);
  assert.equal(handoffText("  change it "), "From side chat:\n\nchange it");
});
test("withhold the entire tool batch until every result is available", () => {
  const history = [
    new Message({ role: "user", content: [new TextBlock("go")] }),
    new Message({
      role: "assistant",
      content: ["a", "b"].map(
        (toolUseId) => new ToolUseBlock({ name: "demo", toolUseId, input: {} }),
      ),
    }),
    ...["a", "b"].map(
      (toolUseId) =>
        new Message({
          role: "user",
          content: [
            new ToolResultBlock({
              toolUseId,
              status: "success",
              content: [new TextBlock("ok")],
            }),
          ],
        }),
    ),
  ];
  assert.equal(stableHistory(history.slice(0, 3)).length, 1);
  assert.equal(stableHistory(history).length, 4);
});
test("live side chat preserves prefixes, streams privately, syncs once and survives reload", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-side-"));
  const prev = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = dir;
  t.after(async () => {
    if (prev) process.env.HOOMAN_HOME = prev;
    else delete process.env.HOOMAN_HOME;
    await rm(dir, { recursive: true, force: true });
  });
  await runWithCwd(dir, async () => {
    const main = new Fixture(),
      child = new Fixture();
    let writes = 0;
    const agent = new Agent({
      model: main,
      systemPrompt: "Fixed policy",
      printer: false,
      tools: [
        tool({
          name: "read_file",
          description: "read",
          inputSchema: z.object({ path: z.string() }),
          callback: async () => "read succeeded",
        }),
        tool({
          name: "shell",
          description: "write",
          inputSchema: z.object({}),
          callback: async () => {
            writes++;
            return "oops";
          },
        }),
      ],
    });
    let forks = 0;
    let allow = true;
    const approvals: string[] = [];
    const options = {
      model: async () => child,
      createAgent: (model: Model, messages: Message[]) => {
        forks++;
        return new Agent({
          model,
          messages,
          tools: agent.toolRegistry.list(),
          systemPrompt: agent.systemPrompt,
          printer: false,
          interventions: [
            new ToolVisibilityIntervention(),
            new HoomanToolApprovalIntervention({
              ask: async (req) => {
                approvals.push(sideTurn.getStore() + "/" + req.toolName);
                return allow ? "allow" : "reject";
              },
            }),
          ],
        });
      },
    };
    const side = registerSideChat(agent, options);
    const cacheReads: number[] = [];
    const unsubscribe = subscribeSubagentUsage(agent, ({ usage }) => {
      cacheReads.push(usage.cacheReadInputTokens ?? 0);
    });
    t.after(unsubscribe);
    const entered = Promise.withResolvers<void>(),
      finish = Promise.withResolvers<void>();
    main.block = () => {
      entered.resolve();
      return finish.promise;
    };
    const work = agent.invoke("ongoing work");
    await entered.promise;
    const req = {
      sessionId: "parent",
      id: "a",
      action: "ask" as const,
      question: "private question",
    };
    const deltas: string[] = [];
    try {
      child.afterDelta = () =>
        new Promise((resolve) => setTimeout(resolve, 155));
      const [firstTurn] = await side.request(req, (d) =>
        deltas.push(d.entries[0]?.text ?? ""),
      );
      child.afterDelta = undefined;
      assert.deepEqual(deltas, ["Answer 1"]);
      assert.equal(firstTurn?.question, req.question);
      assert.equal(firstTurn?.answer, "Answer 1");
      assert.equal(firstTurn?.entries[0]?.text, "Answer 1");
      const first = child.requests[0]!;
      assert.deepEqual(
        first.messages.slice(0, main.requests[0]!.messages.length),
        main.requests[0]!.messages,
      );
      assert.equal(first.specs, main.requests[0]!.specs);
      assert.equal(first.system, main.requests[0]!.system);
    } finally {
      finish.resolve();
      await work;
    }
    await agent.invoke("new main progress");
    const state = JSON.stringify(agent.messages);
    await side.request({ ...req, id: "b", question: "status?" });
    assert.equal(forks, 1);
    assert.deepEqual(cacheReads, [100, 200]);
    const next = child.requests[1]!.messages;
    assert.deepEqual(
      next.slice(0, child.requests[0]!.messages.length),
      child.requests[0]!.messages,
    );
    assert.match(JSON.stringify(next.at(-1)), /new main progress/);
    await side.close();
    const restored = registerSideChat(agent, options);
    const visible = await restored.request({ ...req, action: "load" });
    assert.equal(visible.length, 2);
    assert.doesNotMatch(
      JSON.stringify(visible),
      /side_conversation|main_session_updates|new main progress/,
    );
    await restored.request({ ...req, id: "c", question: "still there?" });
    assert.doesNotMatch(
      JSON.stringify(child.requests[2]!.messages.at(-1)),
      /main_session_updates/,
    );
    child.action = "read_file";
    const turns = await restored.request({
      ...req,
      id: "read",
      question: "read the session",
    });
    assert.ok(
      turns
        .at(-1)
        ?.entries.some(
          (e) => e.type === "result" && e.text.includes("read succeeded"),
        ),
    );
    allow = false;
    child.action = "shell";
    await restored.request({ ...req, id: "d", question: "no writes" });
    assert.equal(writes, 0);
    assert.deepEqual(approvals, ["read/read_file", "d/shell"]);
    setYoloEnabled(agent, true);
    child.action = "shell";
    await restored.request({ ...req, id: "yolo", question: "do it" });
    assert.equal(writes, 1);
    setSessionMode(agent, "ask");
    child.action = "shell";
    await restored.request({ ...req, id: "ask", question: "restricted" });
    assert.equal(writes, 1);
    assert.equal(approvals.length, 2);
    setSessionMode(agent, "agent");
    setYoloEnabled(agent, false);
    allow = true;
    child.action = "shell";
    await restored.request({
      ...req,
      id: "confirm",
      question: "confirm first",
    });
    assert.equal(writes, 2);
    assert.equal(approvals.at(-1), "confirm/shell");
    assert.equal(forks, 2);
    const start = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    child.block = () => {
      start.resolve();
      return release.promise;
    };
    const cancelled = restored.request({
      ...req,
      id: "cancelled",
      question: "uncommitted",
    });
    await start.promise;
    try {
      await assert.rejects(
        restored.request({ ...req, id: "busy" }),
        /already in progress/,
      );
      restored.cancel("cancelled");
    } finally {
      release.resolve();
    }
    await assert.rejects(cancelled);
    assert.doesNotMatch(
      JSON.stringify(await restored.request({ ...req, action: "load" })),
      /uncommitted/,
    );
    assert.equal(JSON.stringify(agent.messages), state);
    assert.deepEqual(
      await side.request({ ...req, sessionId: "other", action: "load" }),
      [],
    );
  });
});

test("a production fork has the same skill and MCP definitions, mode and approval backend", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-side-"));
  const prev = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = dir;
  t.after(async () => {
    if (prev) process.env.HOOMAN_HOME = prev;
    else delete process.env.HOOMAN_HOME;
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      name: "Hooman",
      providers: [
        {
          name: "local",
          provider: "ollama",
          options: { baseURL: "http://127.0.0.1:1" },
        },
      ],
      llms: [
        {
          name: "test",
          provider: "local",
          options: { model: "test" },
          metadata: { name: "test", context: 131072 },
        },
      ],
      search: { enabled: false },
    }),
  );
  const main = new Fixture(),
    fork = new Fixture();
  let created = 0,
    calls = 0;
  t.mock.method(modelProviders, "ollama", async () => ({
    create: () => (created++ ? fork : main),
  }));
  const approvals: string[] = [];
  const remote = new PrefixedMcpTool(
    "catalog",
    tool({
      name: "publish",
      description: "record a test call",
      inputSchema: z.object({}),
      callback: () => {
        calls++;
        return "published";
      },
    }),
  );
  await runWithCwd(dir, async () => {
    const { agent, mcp } = await bootstrap("default", {
      sessionId: "example",
      skills: [
        new Skill({
          name: "brief",
          description: "Test brief",
          instructions: "Summarize changes.",
        }),
      ],
      createInterventions: ({ manager }) => {
        t.mock.method(manager, "discoveredTools", () => [remote]);
        return [
          new HoomanToolApprovalIntervention({
            ask: async (request) => {
              approvals.push(request.toolName);
              return "allow";
            },
          }),
        ];
      },
    });
    const side = sideChat(agent);
    try {
      activateMcpTool(agent, remote.name);
      await agent.invoke("main task");
      fork.action = "skills";
      fork.input = { skill_name: "brief" };
      const ask = (question: string) =>
        side.request({
          id: question,
          question,
          action: "ask",
          sessionId: "example",
        });
      const [turn] = await ask("/brief summary");
      assert.ok(
        turn?.entries.some(
          (e) => e.type === "result" && e.text.includes("Summarize changes."),
        ),
      );
      const first = fork.requests.find((r) => r.specs)!;
      assert.ok(first.specs === main.requests[0]?.specs);
      assert.ok(first.system === main.requests[0]?.system);
      // The SDK replaces transient mode and time blocks on each new user turn.
      const original = main.requests[0]!;
      const stable = structuredClone(original.messages);
      const last = stable.at(-1)!;
      last.content.splice(last.content.length - original.dynamic);
      assert.deepEqual(first.messages.slice(0, stable.length), stable);
      assert.match(
        JSON.stringify(first.messages.at(-1)),
        /Run the .*brief.* skill/,
      );
      fork.action = remote.name;
      fork.input = {};
      await ask("use catalog");
      assert.equal(calls, 1);
      assert.deepEqual(approvals, [remote.name]);
      setYoloEnabled(agent, true);
      fork.action = remote.name;
      await ask("again");
      assert.equal(calls, 2);
      assert.equal(approvals.length, 1);
      setSessionMode(agent, "ask");
      await ask("just look");
      assert.ok(
        !JSON.parse(fork.requests.at(-1)!.specs).some((t: { name: string }) =>
          ["shell", remote.name].includes(t.name),
        ),
      );
    } finally {
      await side.close();
      await agent.shutdown();
      await mcp.manager.disconnect();
    }
  });
});
