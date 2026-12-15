import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Agent,
  Message,
  Model,
  TextBlock,
  ToolResultBlock,
  ToolUseBlock,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import {
  createToolHistoryRecoveryPlugin,
  recoverToolHistory,
} from "../src/core/agent/tool-history-recovery.js";

class StrictModel extends Model {
  messages: readonly Message[] = [];

  override getConfig() {
    return {};
  }

  override updateConfig() {}

  override async *stream(messages: Message[]): AsyncIterable<ModelStreamEvent> {
    this.messages = messages;
    for (const [index, message] of messages.entries()) {
      const calls = message.content.filter(
        (block) => block.type === "toolUseBlock",
      );
      if (!calls.length) continue;
      const next = messages[index + 1];
      assert.equal(next?.role, "user");
      const results = next.content.slice(0, calls.length).map((block) => {
        assert.equal(block.type, "toolResultBlock");
        return block.toolUseId;
      });
      assert.deepEqual(
        new Set(results),
        new Set(calls.map((call) => call.toolUseId)),
      );
    }
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: "Resumed" },
    };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  }
}

test("rejects a model response that ends the turn with an unhandled tool call", async () => {
  class MismatchedStopModel extends StrictModel {
    override async *stream(): AsyncIterable<ModelStreamEvent> {
      yield { type: "modelMessageStartEvent", role: "assistant" };
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: "example",
          toolUseId: "unexpected",
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: "{}" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
    }
  }

  const agent = new Agent({
    model: new MismatchedStopModel(),
    plugins: [createToolHistoryRecoveryPlugin()],
  });
  await assert.rejects(
    agent.invoke("Start"),
    /with a pending tool call.*endTurn/i,
  );
  assert.deepEqual(
    agent.messages.map((message) => message.role),
    ["user"],
  );
});

function toolCalls(...ids: string[]): Message {
  return new Message({
    role: "assistant",
    content: ids.map(
      (toolUseId) =>
        new ToolUseBlock({ toolUseId, name: "example", input: {} }),
    ),
  });
}

const initialPrompt = new Message({
  role: "user",
  content: [new TextBlock("Start")],
});

test("resumes an interrupted tool call before the new user prompt without changing history", async () => {
  const model = new StrictModel();
  const agent = new Agent({
    model,
    plugins: [createToolHistoryRecoveryPlugin()],
    messages: [initialPrompt, toolCalls("missing")],
  });
  await agent.invoke("Continue");

  const [result, prompt] = model.messages[2]!.content;
  assert.equal(result?.type, "toolResultBlock");
  assert.equal(result.status, "error");
  assert.match(
    result.content[0]?.type === "textBlock" ? result.content[0].text : "",
    /outcome is unknown/i,
  );
  assert.equal(prompt?.type, "textBlock");
  assert.equal(prompt.text, "Continue");
  assert.deepEqual(agent.messages[2]!.content, [new TextBlock("Continue")]);
});

test("preserves the real results of a partially recorded tool batch", async () => {
  const realResult = new ToolResultBlock({
    toolUseId: "completed",
    status: "success",
    content: [new TextBlock("Real result")],
  });
  const reply = new Message({
    role: "user",
    content: [realResult, new TextBlock("Follow-up")],
  });
  const model = new StrictModel();
  const agent = new Agent({
    model,
    plugins: [createToolHistoryRecoveryPlugin()],
    messages: [initialPrompt, toolCalls("completed", "missing"), reply],
  });
  await agent.invoke("Continue");

  assert.deepEqual(model.messages[2]!.content.slice(1), reply.content);
  assert.deepEqual(agent.messages[2]!.toJSON(), reply.toJSON());
});

test("inserts a result message when there is no adjacent user reply", () => {
  const call = toolCalls("missing");
  const after = new Message({
    role: "assistant",
    content: [new TextBlock("Stopped")],
  });
  const repaired = recoverToolHistory([initialPrompt, call, after]);
  assert.equal(repaired.length, 4);
  assert.equal(repaired[2]!.role, "user");
  assert.equal(repaired[2]!.content[0]?.type, "toolResultBlock");
  assert.equal(repaired[3], after);
  assert.equal(recoverToolHistory(repaired), repaired);
});

test("returns healthy history unchanged", () => {
  const result = new ToolResultBlock({
    toolUseId: "completed",
    status: "success",
    content: [new TextBlock("Done")],
  });
  const reply = new Message({ role: "user", content: [result] });
  const history = [initialPrompt, toolCalls("completed"), reply];
  assert.equal(recoverToolHistory(history), history);
});
