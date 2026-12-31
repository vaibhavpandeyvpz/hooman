import { OpenAIModel } from "@strands-agents/sdk/models/openai";
import type { OpenAIModelOptions } from "@strands-agents/sdk/models/openai";
import type { ClientOptions } from "openai";
import type {
  LlmOptions,
  OpenAIProviderOptions,
  ReasoningEffort,
} from "./types.js";
import { markTotalInclusiveInputUsage } from "../utils/usage.js";

import { supportsNoEffort } from "./reasoning.js";
import { fetchResponses } from "./openai-responses.js";

export type OpenAIModelParams = OpenAIProviderOptions & LlmOptions;

export function create(
  providerOptions: OpenAIProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): OpenAIModel {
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
  const api = providerOptions.api ?? "responses";
  const level =
    effort ?? (supportsNoEffort(llmOptions.model) ? "none" : undefined);
  const params =
    api === "responses"
      ? {
          reasoning: level
            ? { effort: level, ...(effort ? { summary: "auto" } : {}) }
            : undefined,
        }
      : { reasoning_effort: level };
  const model = new OpenAIModel({
    api,
    modelId: llmOptions.model,
    // Strands checkpoints durable input before per-turn context on supported
    // Responses models. Only main has a session manager, so avoid a main-only
    // routing key that would split its cache from the side conversation.
    ...(api === "responses"
      ? { cacheConfig: { messagesTTL: true, cacheKey: false } }
      : {}),
    ...(providerOptions.apiKey ? { apiKey: providerOptions.apiKey } : {}),
    clientConfig: {
      ...clientConfig,
      ...(api === "responses" ? { fetch: fetchResponses } : {}),
    },
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    params,
  } as OpenAIModelOptions);
  // Responses input_tokens includes both cache reads and writes.
  markTotalInclusiveInputUsage(model);
  return model;
}
