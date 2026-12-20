import { createXai, xai } from "@ai-sdk/xai";
import { VercelModel } from "@strands-agents/sdk/models/vercel";
import type { XaiProviderSettings } from "@ai-sdk/xai";
import type { VercelModelConfig } from "@strands-agents/sdk/models/vercel";
import type {
  LlmOptions,
  XaiProviderOptions,
  ReasoningEffort,
} from "./types.js";
import { markTotalInclusiveInputUsage } from "../utils/usage.js";

export function create(
  providerOptions: XaiProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): VercelModel {
  const settings = Object.fromEntries(
    Object.entries({
      apiKey: providerOptions.apiKey,
      baseURL: providerOptions.baseURL,
      headers: providerOptions.headers,
    }).filter((entry) => entry[1] !== undefined),
  ) as XaiProviderSettings;
  const provider = Object.keys(settings).length > 0 ? createXai(settings) : xai;
  // Grok 3 Mini has two levels. Grok 4.3 also accepts none and medium.
  const reasoningEffort = /grok-4\.3/i.test(llmOptions.model)
    ? effort === "minimal"
      ? "low"
      : (effort ?? "none")
    : !effort
      ? undefined
      : effort === "minimal" || effort === "low"
        ? "low"
        : "high";
  const config: Partial<VercelModelConfig> = {
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    ...(reasoningEffort
      ? { providerOptions: { xai: { reasoningEffort } } }
      : {}),
  };
  const model = new VercelModel({
    provider: provider(llmOptions.model),
    ...config,
  });
  // xAI reports `prompt_tokens` inclusive of `cached_tokens`.
  markTotalInclusiveInputUsage(model);
  return model;
}
