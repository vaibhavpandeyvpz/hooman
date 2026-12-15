import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent, Model, type ModelStreamEvent } from "@strands-agents/sdk";
import {
  enableDesktopNotifications,
  notifyAttention,
} from "../src/core/notifications/index.js";

class FinishModel extends Model {
  constructor(private readonly beforeFinish = () => {}) {
    super();
  }
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(): AsyncIterable<ModelStreamEvent> {
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: "done" },
    };
    yield { type: "modelContentBlockStopEvent" };
    this.beforeFinish();
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  }
}

test("only an enabled agent sends attention events, with one completion per invocation", async () => {
  const agent = new Agent({ model: new FinishModel(), printer: false });
  const other = new Agent({ model: new FinishModel(), printer: false });
  const events: string[] = [];
  let enabled = false;
  enableDesktopNotifications(
    agent,
    () => enabled,
    async (event) => {
      events.push(event);
    },
  );
  await notifyAttention(agent, "approval");
  await agent.invoke("quiet");
  enabled = true;
  await notifyAttention(other, "input");
  await notifyAttention(agent, "input");
  await notifyAttention(agent, "approval");
  await agent.invoke("finish");
  assert.deepEqual(events, ["input", "approval", "complete"]);
});

test("cancelling an active turn suppresses its completion alert", async () => {
  const agent: Agent = new Agent({
    model: new FinishModel(() => agent.cancel()),
    printer: false,
  });
  const events: string[] = [];
  enableDesktopNotifications(
    agent,
    () => true,
    async (event) => {
      events.push(event);
    },
  );
  const result = await agent.invoke("cancel");
  assert.equal(result.stopReason, "cancelled");
  assert.deepEqual(events, []);
});

test("an unavailable notification service does not fail the turn", async (t) => {
  const agent = new Agent({ model: new FinishModel(), printer: false });
  const send = t.mock.fn(async () => {
    throw new Error("test sender unavailable");
  });
  t.mock.method(console, "debug", () => {});
  enableDesktopNotifications(agent, () => true, send);
  const result = await agent.invoke("finish");
  assert.equal(result.stopReason, "endTurn");
  assert.equal(send.mock.callCount(), 1);
});
