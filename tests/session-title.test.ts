import assert from "node:assert/strict";
import { test } from "node:test";
import { modelProviders } from "../src/core/models/index.js";
import {
  LlmProvider as P,
  type ProviderOptions,
} from "../src/core/models/types.js";
import { createTitleModel } from "../src/core/sessions/title-model.js";
import { generateSessionTitle } from "../src/core/sessions/generate-title.js";

const disabled = { type: "disabled" };
const requests: [P, string, Record<string, unknown>, ProviderOptions?][] = [
  [
    P.OpenAI,
    "gpt-5.4",
    { reasoning: { effort: "none" }, max_output_tokens: 64 },
  ],
  [
    P.OpenAI,
    "gpt-5.4",
    { reasoning_effort: "none", max_completion_tokens: 64 },
    { api: "chat" },
  ],
  [P.OpenAI, "gpt-4o", { reasoning: undefined }],
  [
    P.Azure,
    "gpt-5.4",
    { reasoning: { effort: "none" } },
    { resourceName: "test" },
  ],
  [P.OpenAI, "o3", { reasoning: undefined }],
  [P.Google, "gemini-2.5-pro", { generationConfig: { maxOutputTokens: 64 } }],
  [
    P.Google,
    "gemini-2.5-flash",
    {
      generationConfig: {
        maxOutputTokens: 64,
        thinkingConfig: { includeThoughts: false, thinkingBudget: 0 },
      },
    },
  ],
  [P.Anthropic, "claude-sonnet-4-6", { thinking: disabled }],
  [P.Minimax, "MiniMax-M3", { thinking: disabled }],
  [P.Groq, "qwen/qwen3-32b", { reasoning_effort: "none" }],
  [P.OpenRouter, "qwen/qwen3-32b", { reasoning_effort: "none" }],
  [P.Moonshot, "kimi-k2.5", { thinking: disabled }],
  [P.Xai, "grok-4.3", { reasoning_effort: "none" }],
  [P.Ollama, "qwen3", { think: false, options: { num_predict: 64 } }],
];

for (const [provider, model, expected, extra] of requests) {
  test(
    provider +
      " " +
      model +
      " title request is independent of chat effort (" +
      Object.keys(expected)[0] +
      ")",
    async (t) => {
      const payloads: Record<string, unknown>[] = [];
      t.mock.method(
        globalThis,
        "fetch",
        async (input: RequestInfo | URL, init?: RequestInit) => {
          payloads.push(
            JSON.parse(
              typeof init?.body === "string"
                ? init.body
                : await (input as Request).text(),
            ),
          );
          // Stop at the transport boundary without calling a provider.
          return new Response("{}", {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        },
      );
      const factory = await modelProviders[provider]();
      const providerOptions = { apiKey: "fixture", ...extra };
      const llmOptions = { model, maxTokens: 8192 };
      const chat = await factory.create(providerOptions, llmOptions, "high");
      const before = JSON.stringify(chat.getConfig());
      const stream = t.mock.method(chat, "streamAggregated");
      await generateSessionTitle(chat, "Fix my widget", {
        createTitleModel: () =>
          createTitleModel({ provider, providerOptions, llmOptions }, factory),
      });
      assert.equal(stream.mock.callCount(), 0);
      assert.equal(JSON.stringify(chat.getConfig()), before);
      assert.equal(payloads.length, 1);
      const payload = payloads[0];
      assert.match(JSON.stringify(payload), /Fix my widget/);
      assert.equal(payload.tools, undefined);
      assert.equal(payload.include, undefined);
      for (const [field, value] of Object.entries(expected))
        assert.deepEqual(payload[field], value, field);
    },
  );
}

test("Bedrock and MLX title models disable thinking without loading weights or making requests", async () => {
  for (const [provider, model] of [
    [P.Bedrock, "us.anthropic.claude-sonnet-4-6"],
    [P.Mlx, "mlx-community/Qwen3.5"],
  ] as const) {
    const factory = await modelProviders[provider]();
    const title = await createTitleModel(
      { provider, providerOptions: {}, llmOptions: { model, maxTokens: 32 } },
      factory,
    );
    assert.ok(title);
    const config = title.getConfig();
    assert.equal(config.maxTokens, 32);
    if (provider === P.Bedrock)
      assert.deepEqual(Reflect.get(config, "additionalRequestFields"), {
        thinking: disabled,
      });
    else assert.equal(Reflect.get(config, "effort"), undefined);
  }
});

test("missing title factory never falls back to the live chat model", async (t) => {
  const factory = await modelProviders.openai();
  const chat = await factory.create(
    { apiKey: "fixture" },
    { model: "o3" },
    "high",
  );
  const stream = t.mock.method(chat, "streamAggregated");
  assert.equal(await generateSessionTitle(chat, "Hi"), null);
  assert.equal(stream.mock.callCount(), 0);
});
