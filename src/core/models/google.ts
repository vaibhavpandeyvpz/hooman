import { readApiKey } from "../secrets/api-key.js";
import { googleClient } from "./google-client.js";
import { GoogleModel } from "@strands-agents/sdk/models/google";
import type { GoogleModelOptions } from "@strands-agents/sdk/models/google";
import type { GoogleProviderOptions, LlmOptions } from "./types.js";

function build(
  providerOptions: GoogleProviderOptions,
  llmOptions: LlmOptions,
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
    ...(providerOptions.reasoning?.effort
      ? { thinkingConfig: { includeThoughts: true, thinkingBudget: -1 } }
      : {}),
  };
  return new GoogleModel({
    modelId: llmOptions.model,
    client: googleClient(providerOptions),
    ...(Object.keys(params).length > 0 ? { params } : {}),
  } as GoogleModelOptions);
}

export function create(options: GoogleProviderOptions, llmOptions: LlmOptions) {
  if (!options.secret) return build(options, llmOptions);
  return readApiKey(options.secret).then((apiKey) =>
    build({ ...options, apiKey }, llmOptions),
  );
}
