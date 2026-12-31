import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Message, TextBlock } from "@strands-agents/sdk";
import { create } from "../src/core/models/openai.js";
import { toAdditiveUsage } from "../src/core/utils/usage.js";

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
test("Responses caches the same stable prefix for main and forked requests", async (t) => {
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("data: " + JSON.stringify(complete([message])) + "\n\n", {
        headers: { "content-type": "text/event-stream" },
      }),
  );
  const user = (...parts: string[]) =>
    new Message({ role: "user", content: parts.map((p) => new TextBlock(p)) });
  const request = async (model: string, fork = false) => {
    const agentModel = create({ apiKey: "fixture" }, { model });
    const messages = fork
      ? [
          user("Main"),
          new Message({ role: "assistant", content: [new TextBlock("Hello")] }),
          user("Side question", "New time"),
        ]
      : [user("Main", "Old time")];
    await Array.fromAsync(
      agentModel.stream(messages, {
        systemPrompt: "Shared instructions",
        dynamicTrailingBlocks: 1,
        ...(fork ? {} : { agentMetadata: { sessionId: "main" } }),
      }),
    );
    const init = fetch.mock.calls.at(-1)!.arguments[1] as RequestInit;
    return JSON.parse(String(init.body));
  };

  const main = await request("gpt-6.2-astra");
  const side = await request("gpt-6.2-astra", true);
  for (const body of [main, side]) {
    assert.equal(body.prompt_cache_options.mode, "explicit");
    assert.equal(body.prompt_cache_key, undefined);
    assert.equal(body.input[0].role, "developer");
    assert.equal(body.input[0].content[0].text, "Shared instructions");
    const parts = body.input.at(-1).content;
    assert.equal(parts[0].prompt_cache_breakpoint.mode, "explicit");
    assert.equal(parts[1].prompt_cache_breakpoint, undefined);
  }
  assert.deepEqual(side.input[0], main.input[0]);
  assert.deepEqual(side.input[1].content, main.input[1].content.slice(0, 1));

  const legacy = await request("gpt-4o");
  assert.equal(legacy.prompt_cache_options, undefined);
  assert.doesNotMatch(JSON.stringify(legacy), /prompt_cache_breakpoint/);
});

test("Responses meters count cache reads and writes once", () => {
  const model = create({ apiKey: "fixture" }, { model: "gpt-6.2-astra" });
  const usage = {
    inputTokens: 12299,
    cacheReadInputTokens: 11803,
    cacheWriteInputTokens: 170,
    outputTokens: 36,
    totalTokens: 12335,
  };
  assert.deepEqual(toAdditiveUsage(usage, model), {
    ...usage,
    inputTokens: 326,
    totalTokens: 362,
  });
  assert.equal(toAdditiveUsage(usage, null), usage);
});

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
