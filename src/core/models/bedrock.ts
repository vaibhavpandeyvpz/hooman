import type { BedrockRuntimeClientConfig } from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-provider-ini";
import { BedrockModel } from "@strands-agents/sdk/models/bedrock";
import type { BedrockModelOptions } from "@strands-agents/sdk";
import type {
  BedrockProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "./types.js";
import { claudeThinking } from "./reasoning.js";

export type BedrockLlmParams = BedrockProviderOptions & LlmOptions;

export function create(
  providerOptions: BedrockProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): BedrockModel {
  const clientConfig: BedrockRuntimeClientConfig = {};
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
    ...(Object.keys(clientConfig).length > 0 ? { clientConfig } : {}),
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
