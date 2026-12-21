import { StrandsOllamaModel } from "./strands-ollama.js";
import type {
  LlmOptions,
  OllamaProviderOptions,
  ReasoningEffort,
} from "../types.js";

/** Strands {@link Model} backed by local (or remote) Ollama via `ollama` JS. */
export function create(
  providerOptions: OllamaProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): StrandsOllamaModel {
  const maxTokens =
    typeof llmOptions.maxTokens === "number" &&
    Number.isFinite(llmOptions.maxTokens)
      ? llmOptions.maxTokens
      : 64_000;
  // Ollama's `think` accepts level strings on supported models. Map the shared
  // effort onto a level (`minimal`/`low` -> `low`).
  const think = effort === "minimal" ? "low" : effort;
  const options = {
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { top_p: llmOptions.topP } : {}),
  };
  return new StrandsOllamaModel({
    modelId: llmOptions.model,
    maxTokens,
    ...(providerOptions.baseURL ? { host: providerOptions.baseURL } : {}),
    think: think ?? false,
    ...(Object.keys(options).length > 0 ? { options } : {}),
  });
}
