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
  // OpenAI reports `input_tokens` inclusive of `cached_tokens` (Responses
  // API; the Chat Completions path reports no cache detail at all).
  markTotalInclusiveInputUsage(model);
  return model;
}
