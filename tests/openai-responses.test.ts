import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Message, TextBlock } from "@strands-agents/sdk";
import { create } from "../src/core/models/openai.js";

async function replay(t: TestContext, events: object[]) {
  const sse = events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("");
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(sse, { headers: { "content-type": "text/event-stream" } }),
  );
  const model = create({ apiKey: "fixture" }, { model: "fixture" });
  const eventsOut = [];
  for await (const event of model.stream([
    new Message({ role: "user", content: [new TextBlock("Hi")] }),
  ]))
    eventsOut.push(event);
  return eventsOut;
}
const complete = (output: object[]) => ({
  type: "response.completed",
  response: { output },
});
const message = {
  type: "message",
  id: "m",
  content: [{ type: "output_text", text: "Hello" }],
};
for (const prefix of ["", "He", "Hello"]) {
  test(`recover completed text exactly once after ${prefix.length} streamed characters`, async (t) => {
    const events = await replay(t, [
      ...(prefix
        ? [
            {
              type: "response.output_text.delta",
              output_index: 0,
              content_index: 0,
              delta: prefix,
            },
          ]
        : []),
      complete([message]),
    ]);
    assert.equal(
      events
        .flatMap((e) =>
          e.type === "modelContentBlockDeltaEvent" &&
          e.delta.type === "textDelta"
            ? [e.delta.text]
            : [],
        )
        .join(""),
      "Hello",
    );
  });
}
test("reasoning-only completion is an actionable error", async (t) => {
  await assert.rejects(
    replay(t, [complete([{ type: "reasoning", summary: [] }])]),
    /without returning assistant text or a tool call/,
  );
});
test("tool-only completion remains a tool turn", async (t) => {
  const item = { type: "function_call", id: "f", call_id: "c", name: "test" };
  const events = await replay(t, [
    { type: "response.output_item.added", item },
    {
      type: "response.function_call_arguments.done",
      item_id: "f",
      arguments: "{}",
    },
    complete([item]),
  ]);
  assert.ok(
    events.some(
      (e) => e.type === "modelMessageStopEvent" && e.stopReason === "toolUse",
    ),
  );
});
