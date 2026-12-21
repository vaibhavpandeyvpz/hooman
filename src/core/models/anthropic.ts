import type { ClientOptions } from "@anthropic-ai/sdk";
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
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
  const clientConfig: ClientOptions | undefined =
    providerOptions.baseURL || providerOptions.headers
      ? {
          ...(providerOptions.baseURL
            ? { baseURL: providerOptions.baseURL }
            : {}),
          ...(providerOptions.headers
            ? { defaultHeaders: providerOptions.headers }
            : {}),
        }
      : undefined;
  const params = claudeThinking(llmOptions.model, effort);
  // Anthropic requires sampling controls like `temperature` / `top_p` to be
  // unset (or left at defaults) when thinking is enabled, so we drop custom
  // values on the thinking path.
  const sendSamplingControls = effort === undefined;

  return new AnthropicModel({
    modelId: llmOptions.model,
    ...(providerOptions.apiKey ? { apiKey: providerOptions.apiKey } : {}),
    ...(clientConfig && Object.keys(clientConfig).length > 0
      ? { clientConfig }
      : {}),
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
