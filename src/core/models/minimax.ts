import { createAnthropic } from "@ai-sdk/anthropic";
import { VercelModel } from "@strands-agents/sdk/models/vercel";
import type { VercelModelConfig } from "@strands-agents/sdk/models/vercel";
import type {
  LlmOptions,
  MinimaxProviderOptions,
  ReasoningEffort,
} from "./types.js";
import { markTotalInclusiveInputUsage } from "../utils/usage.js";

const DEFAULT_BASE_URL = "https://api.minimax.io/anthropic/v1";

export function create(
  providerOptions: MinimaxProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): VercelModel {
  const provider = createAnthropic({
    baseURL: providerOptions.baseURL ?? DEFAULT_BASE_URL,
    ...(providerOptions.apiKey ? { apiKey: providerOptions.apiKey } : {}),
    ...(providerOptions.headers ? { headers: providerOptions.headers } : {}),
  });

  const anthropicProviderOptions = effort
    ? {
        thinking: { type: "adaptive" as const },
        effort: effort === "minimal" ? "low" : effort,
      }
    : /^minimax-m3(?:$|-)/i.test(llmOptions.model)
      ? { thinking: { type: "disabled" as const } }
      : undefined;
  const config: Partial<VercelModelConfig> = {
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    ...(anthropicProviderOptions
      ? { providerOptions: { anthropic: anthropicProviderOptions } }
      : {}),
  };

  const model = new VercelModel({
    provider: provider(llmOptions.model),
    ...config,
  });
  // The AI SDK Anthropic provider reports `inputTokens.total` inclusive of cache
  // reads/writes (unlike the native Anthropic-style additive shape).
  markTotalInclusiveInputUsage(model);
  return model;
}
