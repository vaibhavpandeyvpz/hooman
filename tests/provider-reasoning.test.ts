import assert from "node:assert/strict";
import { test } from "node:test";
import { Message, TextBlock } from "@strands-agents/sdk";
import { create as azure } from "../src/core/models/azure.js";
import { create as openai } from "../src/core/models/openai.js";

for (const provider of ["azure", "openai"] as const) {
  for (const effort of ["high", undefined] as const) {
    test(`${provider} deployment aliases preserve explicit reasoning settings (${effort ?? "off"})`, async (t) => {
      const deployment = provider + "-gpt-6.2-sol";
      let request:
        | { model: string; reasoning?: { effort: string; summary: string } }
        | undefined;
      t.mock.method(
        globalThis,
        "fetch",
        async (_url: unknown, init: RequestInit) => {
          request = JSON.parse(String(init.body));
          const events = [
            ...(request?.reasoning?.summary
              ? [
                  {
                    type: "response.reasoning_summary_text.delta",
                    item_id: "rs_1",
                    summary_index: 0,
                    delta: "Provider summary",
                  },
                ]
              : []),
            {
              type: "response.output_text.delta",
              item_id: "msg_1",
              output_index: 0,
              content_index: 0,
              delta: "Hello",
            },
            {
              type: "response.completed",
              response: {
                output: [
                  {
                    type: "message",
                    id: "msg_1",
                    content: [{ type: "output_text", text: "Hello" }],
                  },
                ],
              },
            },
          ];
          return new Response(
            events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""),
            { headers: { "content-type": "text/event-stream" } },
          );
        },
      );
      const model =
        provider === "openai"
          ? openai(
              { apiKey: "fixture", api: "responses" },
              { model: deployment },
              effort,
            )
          : azure(
              { apiKey: "fixture", resourceName: "example" },
              { model: deployment },
              effort,
            );
      const summaries: string[] = [];
      for await (const event of model.stream([
        new Message({ role: "user", content: [new TextBlock("Hi")] }),
      ])) {
        if (
          event.type === "modelContentBlockDeltaEvent" &&
          event.delta.type === "reasoningContentDelta"
        )
          summaries.push(event.delta.text ?? "");
      }
      assert.equal(request?.model, deployment);
      assert.deepEqual(
        request?.reasoning,
        effort ? { effort, summary: "auto" } : undefined,
      );
      assert.deepEqual(summaries, effort ? ["Provider summary"] : []);
    });
  }
}
