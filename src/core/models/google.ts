import { googleClient } from "./google-client.js";
import { GoogleModel } from "@strands-agents/sdk/models/google";
import type { GoogleModelOptions } from "@strands-agents/sdk/models/google";
import type {
  GoogleProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "./types.js";

export function create(
  providerOptions: GoogleProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): GoogleModel {
  const params = {
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxOutputTokens: llmOptions.maxTokens }
      : {}),
    // Any effort enables Gemini thinking and streams thoughts; `thinkingBudget:
    // -1` lets the model size the budget dynamically (no fixed budget).
    ...(effort
      ? { thinkingConfig: { includeThoughts: true, thinkingBudget: -1 } }
      : /gemini-2\.5-flash/i.test(llmOptions.model)
        ? { thinkingConfig: { includeThoughts: false, thinkingBudget: 0 } }
        : {}),
  };
  return new GoogleModel({
    modelId: llmOptions.model,
    client: googleClient(providerOptions),
    ...(Object.keys(params).length > 0 ? { params } : {}),
  } as GoogleModelOptions);
}
