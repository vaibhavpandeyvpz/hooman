import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { EventStreamCodec } from "@smithy/core/event-streams";
import { Agent, Message, TextBlock, tool } from "@strands-agents/sdk";
import { z } from "zod";
import { modelProviders } from "../src/core/models/index.js";
import { LlmProvider as P } from "../src/core/models/types.js";

function sse(events: object[], named = false) {
  return new Response(
    events
      .map(
        (event) =>
          (named ? "event: " + Reflect.get(event, "type") + "\n" : "") +
          `data: ${JSON.stringify(event)}\n\n`,
      )
      .join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

function response(deltas: object[], reason: string) {
  const chunks = [{ role: "assistant" }, ...deltas, {}].map((delta, i) => ({
    id: "chatcmpl-test",
    object: "chat.completion.chunk",
    created: 1,
    model: "test",
    choices: [
      {
        index: 0,
        delta,
        finish_reason: i === deltas.length + 1 ? reason : null,
      },
    ],
  }));
  return sse(chunks);
}

// Exercise the real provider parsers and Strands execution loop. A tool start
// alone is insufficient: every call needs a matching result on the next turn.
for (const provider of [P.Moonshot, P.OpenRouter, P.Groq, P.OpenAI, P.Xai]) {
  for (const scenario of ["batched", "interleaved", "repeated"]) {
    // xAI's chat protocol sends each call with complete arguments.
    if (scenario === "interleaved" && provider === P.Xai) continue;
    test(`${provider} executes all ${scenario} tool calls once`, async (t) => {
      const names =
        scenario === "repeated"
          ? ["probe", "probe", "probe"]
          : ["probe", "inspect", "probe"];
      const calls = names.map((name, index) => ({
        index,
        id: `call_${index}`,
        type: "function",
        function: { name, arguments: JSON.stringify({ value: index }) },
      }));
      const requests: {
        role: string;
        content: string;
        tool_call_id?: string;
        tool_calls?: { id: string }[];
      }[][] = [];
      const deltas: object[] =
        scenario === "interleaved"
          ? [
              {
                tool_calls: calls.map((call) => ({
                  ...call,
                  function: {
                    name: call.function.name,
                    arguments: '{"value":',
                  },
                })),
              },
              ...calls.toReversed().map(({ index }) => ({
                tool_calls: [{ index, function: { arguments: index + "}" } }],
              })),
            ]
          : [{ tool_calls: calls }];
      if (scenario === "batched") deltas.unshift({ content: "Checking." });
      t.mock.method(
        globalThis,
        "fetch",
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const body =
            typeof init?.body === "string"
              ? init.body
              : await (input as Request).text();
          requests.push(JSON.parse(body).messages);
          return requests.length === 1
            ? response(deltas, "tool_calls")
            : response([{ content: "Done." }], "stop");
        },
      );
      const factory = await modelProviders[provider]();
      const model = await factory.create(
        {
          apiKey: "test",
          ...(provider === P.OpenAI ? { api: "chat" as const } : {}),
        },
        { model: "test" },
      );
      const executed: string[] = [];
      const tools = ["probe", "inspect"].map((name) =>
        tool({
          name,
          description: "Local test",
          inputSchema: z.object({ value: z.number() }),
          callback: ({ value }) => {
            const result = `${name}-${value}`;
            executed.push(result);
            return result;
          },
        }),
      );
      const agent = new Agent({ model, tools, printer: false });
      const announced: string[] = [];
      const completed: string[] = [];
      for await (const event of agent.stream("Check all three")) {
        if (
          event.type === "modelStreamUpdateEvent" &&
          event.event.type === "modelContentBlockStartEvent" &&
          event.event.start?.type === "toolUseStart"
        )
          announced.push(event.event.start.toolUseId);
        if (event.type === "afterToolCallEvent")
          completed.push(event.toolUse.toolUseId);
      }
      const ids = calls.map((call) => call.id);
      const expected = names.map((name, i) => `${name}-${i}`);
      assert.deepEqual(announced, ids);
      assert.deepEqual(executed.toSorted(), expected.toSorted());
      assert.deepEqual(completed.toSorted(), ids);
      assert.equal(requests.length, 2);
      const messages = requests[1]!;
      const assistant = messages.find((m) => m.role === "assistant")!;
      if (scenario === "batched") assert.equal(assistant.content, "Checking.");
      assert.deepEqual(
        assistant.tool_calls?.map((c) => c.id),
        ids,
      );
      const results = messages.filter((m) => m.role === "tool");
      assert.deepEqual(
        results.map((m) => m.tool_call_id),
        ids,
      );
      // Some adapters encode the tool result as a JSON array of text parts.
      results.forEach((m, i) => assert.ok(m.content.includes(expected[i]!)));
    });
  }
}

// The Responses and Anthropic parsers use different wire formats. Start
// both calls before either finishes and close the second one first.
for (const provider of [P.Azure, P.OpenAI, P.Minimax, P.Anthropic]) {
  const anthropic = provider === P.Minimax || provider === P.Anthropic;
  test(`${provider} preserves overlapping ${anthropic ? "Anthropic" : "Responses"} calls`, async (t) => {
    const calls = [0, 1].map((index) => ({
      index,
      id: "call_" + index,
      name: "probe",
      input: JSON.stringify({ value: index }),
    }));
    const events = anthropic
      ? [
          {
            type: "message_start",
            message: {
              id: "msg",
              role: "assistant",
              content: [],
              usage: { input_tokens: 1 },
            },
          },
          ...calls.map(({ index, id, name }) => ({
            type: "content_block_start",
            index,
            content_block: { type: "tool_use", id, name, input: {} },
          })),
          ...calls.toReversed().flatMap(({ index, input }) => [
            {
              type: "content_block_delta",
              index,
              delta: { type: "input_json_delta", partial_json: input },
            },
            { type: "content_block_stop", index },
          ]),
          {
            type: "message_delta",
            delta: { stop_reason: "tool_use" },
            usage: { output_tokens: 1 },
          },
          { type: "message_stop" },
        ]
      : [
          ...calls.map(({ index, id, name }) => ({
            type: "response.output_item.added",
            output_index: index,
            item: {
              type: "function_call",
              id: "f" + index,
              call_id: id,
              name,
              arguments: "",
            },
          })),
          ...calls.toReversed().flatMap(({ index, id, name, input }) => [
            {
              type: "response.function_call_arguments.delta",
              output_index: index,
              item_id: "f" + index,
              delta: input,
            },
            {
              type: "response.function_call_arguments.done",
              output_index: index,
              item_id: "f" + index,
              arguments: input,
            },
            {
              type: "response.output_item.done",
              output_index: index,
              item: {
                type: "function_call",
                id: "f" + index,
                call_id: id,
                name,
                arguments: input,
                status: "completed",
              },
            },
          ]),
          { type: "response.completed", response: { output: [] } },
        ];
    t.mock.method(globalThis, "fetch", async () => sse(events, anthropic));
    const factory = await modelProviders[provider]();
    const model = await factory.create(
      { apiKey: "test", resourceName: "example" },
      { model: "test", maxTokens: 100 },
    );
    const actual = [];
    for await (const block of model.streamAggregated([
      new Message({ role: "user", content: [new TextBlock("Test")] }),
    ])) {
      if (block.type === "toolUseBlock")
        actual.push([block.toolUseId, block.name, block.input]);
    }
    assert.deepEqual(
      actual,
      calls.map(({ id, name, index }) => [id, name, { value: index }]),
    );
  });
}

test("Bedrock keeps interleaved ConverseStream arguments with their original blocks", async (t) => {
  const factory = await modelProviders[P.Bedrock]();
  const model = await factory.create(
    { accessKeyId: "test", secretAccessKey: "test" },
    { model: "amazon.nova-lite-v1:0", maxTokens: 100 },
  );
  const codec = new EventStreamCodec(
    (bytes) => Buffer.from(bytes).toString(),
    (text) => Buffer.from(text),
  );
  const frame = (type: string, body: object) =>
    codec.encode({
      headers: {
        ":message-type": { type: "string", value: "event" },
        ":event-type": { type: "string", value: type },
        ":content-type": { type: "string", value: "application/json" },
      },
      body: Buffer.from(JSON.stringify(body)),
    });
  const frames = [
    frame("messageStart", { role: "assistant" }),
    ...[0, 1].map((i) =>
      frame("contentBlockStart", {
        contentBlockIndex: i,
        start: { toolUse: { toolUseId: "id_" + i, name: "probe" } },
      }),
    ),
    ...[1, 0].flatMap((i) => [
      frame("contentBlockDelta", {
        contentBlockIndex: i,
        delta: { toolUse: { input: JSON.stringify({ value: i }) } },
      }),
      frame("contentBlockStop", { contentBlockIndex: i }),
    ]),
    frame("messageStop", { stopReason: "tool_use" }),
  ];
  // Mock only the HTTP handler, leaving AWS's binary event decoder in place.
  const client = Reflect.get(model, "_client");
  t.mock.method(client.config.requestHandler, "handle", async () => ({
    response: {
      statusCode: 200,
      headers: { "content-type": "application/vnd.amazon.eventstream" },
      body: Readable.from(frames),
    },
  }));
  const actual = [];
  for await (const block of model.streamAggregated([
    new Message({ role: "user", content: [new TextBlock("Test")] }),
  ])) {
    if (block.type === "toolUseBlock")
      actual.push([block.toolUseId, block.input]);
  }
  assert.deepEqual(actual, [
    ["id_0", { value: 0 }],
    ["id_1", { value: 1 }],
  ]);
});
