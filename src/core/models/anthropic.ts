import type { ClientOptions } from "@anthropic-ai/sdk";
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { EventSourceMessage } from "eventsource-parser/stream";
import { ContentBlocks } from "./content-blocks.js";
import type {
  AnthropicProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "./types.js";
import { claudeThinking } from "./reasoning.js";

export type AnthropicModelParams = AnthropicProviderOptions & LlmOptions;

export function create(
  providerOptions: AnthropicProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): AnthropicModel {
  const clientConfig: ClientOptions = {
    fetch: fetchAnthropic,
    ...(providerOptions.baseURL ? { baseURL: providerOptions.baseURL } : {}),
    ...(providerOptions.headers
      ? { defaultHeaders: providerOptions.headers }
      : {}),
  };
  const params = claudeThinking(llmOptions.model, effort);
  // Anthropic requires sampling controls like `temperature` / `top_p` to be
  // unset (or left at defaults) when thinking is enabled, so we drop custom
  // values on the thinking path.
  const sendSamplingControls = effort === undefined;

  return new AnthropicModel({
    modelId: llmOptions.model,
    ...(providerOptions.apiKey ? { apiKey: providerOptions.apiKey } : {}),
    clientConfig,
    ...(sendSamplingControls && llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(sendSamplingControls && llmOptions.topP !== undefined
      ? { top_p: llmOptions.topP }
      : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    params,
  });
}

// The native Anthropic adapter discards content_block indices. Keep the
// original SSE payloads intact while grouping overlapping indexed events.
const fetchAnthropic: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("text/event-stream")
  )
    return response;

  const blocks = new ContentBlocks<string>();
  const body = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .pipeThrough(
      new TransformStream<EventSourceMessage, string>({
        transform({ event, data, id }, controller) {
          const frame =
            (id ? "id: " + id + "\n" : "") +
            (event ? "event: " + event + "\n" : "") +
            data
              .split("\n")
              .map((line) => "data: " + line + "\n")
              .join("") +
            "\n";
          if (event === "message_stop") blocks.finish();
          if (
            event !== "content_block_start" &&
            event !== "content_block_delta" &&
            event !== "content_block_stop"
          ) {
            controller.enqueue(frame);
            return;
          }
          const { index } = JSON.parse(data);
          const phase =
            event === "content_block_start"
              ? "start"
              : event === "content_block_stop"
                ? "end"
                : "delta";
          for (const next of blocks.push(index, frame, phase))
            controller.enqueue(next);
        },
      }),
    )
    .pipeThrough(new TextEncoderStream());
  return new Response(body, response);
};
