import type {
  BedrockRuntimeClientConfig,
  ConverseStreamOutput,
} from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-provider-ini";
import { eventStreamSerdeProvider } from "@smithy/core/event-streams";
import { BedrockModel } from "@strands-agents/sdk/models/bedrock";
import { ContentBlocks } from "./content-blocks.js";
import type { BedrockModelOptions } from "@strands-agents/sdk";
import type {
  BedrockProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "./types.js";
import { claudeThinking } from "./reasoning.js";

export type BedrockLlmParams = BedrockProviderOptions & LlmOptions;

// Bedrock retains the block index in its decoded event stream, but Strands
// discards it when converting ConverseStream events to model events.
async function* orderBedrockBlocks<T>(events: AsyncIterable<T>) {
  const blocks = new ContentBlocks<T>();
  for await (const event of events) {
    const chunk = event as ConverseStreamOutput;
    if (chunk.contentBlockStart) {
      yield* blocks.push(
        chunk.contentBlockStart.contentBlockIndex!,
        event,
        "start",
      );
    } else if (chunk.contentBlockDelta) {
      yield* blocks.push(
        chunk.contentBlockDelta.contentBlockIndex!,
        event,
        "delta",
      );
    } else if (chunk.contentBlockStop) {
      yield* blocks.push(
        chunk.contentBlockStop.contentBlockIndex!,
        event,
        "end",
      );
    } else {
      if (chunk.messageStop) blocks.finish();
      yield event;
    }
  }
}

export function create(
  providerOptions: BedrockProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): BedrockModel {
  const clientConfig: BedrockRuntimeClientConfig = {
    eventStreamSerdeProvider(options) {
      const codec = eventStreamSerdeProvider(options);
      return {
        serialize: codec.serialize.bind(codec),
        deserialize: (body, parse) =>
          orderBedrockBlocks(codec.deserialize(body, parse)),
      };
    },
  };
  if (providerOptions.accessKeyId && providerOptions.secretAccessKey) {
    clientConfig.credentials = {
      accessKeyId: providerOptions.accessKeyId,
      secretAccessKey: providerOptions.secretAccessKey,
      ...(providerOptions.sessionToken
        ? { sessionToken: providerOptions.sessionToken }
        : {}),
    };
  } else if (providerOptions.profile?.trim()) {
    clientConfig.credentials = fromIni({
      profile: providerOptions.profile.trim(),
    });
  }
  const additionalRequestFields = /claude/i.test(llmOptions.model)
    ? claudeThinking(llmOptions.model, effort)
    : undefined;
  const sendSamplingControls = !effort || !additionalRequestFields;
  return new BedrockModel({
    modelId: llmOptions.model,
    region: providerOptions.region ?? "us-west-2",
    // Auto-inject prompt-cache points (after tools + last user message) for
    // models that support it; a no-op on models that don't.
    cacheConfig: { strategy: "auto" },
    clientConfig,
    ...(providerOptions.apiKey !== undefined
      ? { apiKey: providerOptions.apiKey }
      : {}),
    ...(sendSamplingControls && llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(sendSamplingControls && llmOptions.topP !== undefined
      ? { topP: llmOptions.topP }
      : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    ...(additionalRequestFields ? { additionalRequestFields } : {}),
  } as BedrockModelOptions);
}
