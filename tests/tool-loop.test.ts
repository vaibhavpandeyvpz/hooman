import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Agent,
  Model,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import { createToolHistoryRecoveryPlugin } from "../src/core/agent/tool-history-recovery.js";
import { createToolVisibilityPlugin } from "../src/core/agent/tool-visibility-plugin.js";
import { McpToolCatalog } from "../src/core/agent/mcp-tool-catalog.js";
import {
  createShellTools,
  getShellJobManager,
} from "../src/core/shell/index.js";

class ScriptedModel extends Model {
  tools: string[] = [];
  commands: string[] = [];
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(
    _messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.tools.push(JSON.stringify(options?.toolSpecs ?? []));
    yield { type: "modelMessageStartEvent", role: "assistant" };
    const job = this.commands.shift();
    if (job) {
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: "shell_output",
          toolUseId: "call-" + this.tools.length,
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify({ job_id: job, block: false }),
        },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
    } else {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Finished" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
    }
  }
}

function setup() {
  const model = new ScriptedModel();
  const agent = new Agent({
    model,
    printer: false,
    tools: createShellTools(),
    plugins: [
      createToolHistoryRecoveryPlugin(),
      createToolVisibilityPlugin(new McpToolCatalog()),
    ],
  });
  return { agent, model, manager: getShellJobManager(agent) };
}

test("shell tool definitions stay identical across background job state changes", async (t) => {
  const { agent, model, manager } = setup();
  await agent.invoke("Check the Node version");
  const first = model.tools[0]!;
  assert.deepEqual(
    JSON.parse(first).map((spec: { name: string }) => spec.name),
    ["shell", "shell_output", "shell_stop"],
  );
  const jobs = [{ status: "running" }];
  t.mock.method(manager, "list", () => jobs);
  await agent.invoke("Read the job");
  assert.equal(model.tools[1], first);
  jobs[0]!.status = "completed";
  await agent.invoke("Read finished job");
  assert.equal(model.tools[2], first);
});

test("a model cannot repeatedly query an invented shell job", async (t) => {
  const { agent, model, manager } = setup();
  const output = t.mock.method(manager, "output");
  model.commands = Array(6).fill("node_version_check");
  await assert.rejects(
    agent.invoke("Check the Node version"),
    /shell_output.*failed twice/,
  );
  assert.equal(output.mock.callCount(), 2);
  assert.match(
    JSON.stringify(agent.messages.at(-1)),
    /Only use a job_id returned/,
  );
  assert.equal(model.tools.length, 3);
  assert.equal(agent.messages.at(-1)?.role, "user");
  model.commands = ["node_version_check"];
  await agent.invoke("Try again");
  assert.equal(output.mock.callCount(), 3);
});

test("allow corrected arguments and repeated successful shell polling", async (t) => {
  const { agent, model, manager } = setup();
  const output = t.mock.method(manager, "output", async (id: string) => {
    if (id === "bad") throw Error("unknown job");
    return {
      jobId: id,
      status: "running",
      output: "",
      truncated: false,
      ready: true,
    };
  });
  model.commands = ["bad", "bad", "valid", "valid", "valid", "valid"];
  await agent.invoke("Read the job");
  assert.equal(output.mock.callCount(), 6);
});

test("different errors from the same request may still indicate progress", async (t) => {
  const { agent, model, manager } = setup();
  let attempt = 0;
  t.mock.method(manager, "output", async () => {
    throw Error("Attempt " + ++attempt);
  });
  model.commands = ["job", "job", "job"];
  await agent.invoke("Check the command");
  assert.equal(attempt, 3);
});
