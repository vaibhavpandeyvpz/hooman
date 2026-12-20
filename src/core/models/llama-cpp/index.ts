import type { ModelSession } from "../index.js";
import { StrandsLlamaCppModel } from "./strands-llama-cpp.js";
import type {
  LlamaCppProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "../types.js";

/**
 * Strands {@link Model} backed by in-process llama.cpp via `node-llama-cpp`.
 * GGUF weights are fetched from the Hugging Face Hub (via `@huggingface/hub`)
 * into `~/.hooman/cache/huggingface` on first use.
 */
export function create(
  providerOptions: LlamaCppProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
  session?: ModelSession,
): StrandsLlamaCppModel {
  // Model settings take precedence, including zero layers and disabled flash attention.
  const context = llmOptions.context ?? providerOptions.context;
  const gpuLayers = llmOptions.gpuLayers ?? providerOptions.gpuLayers;
  const flashAttention =
    llmOptions.flashAttention ?? providerOptions.flashAttention;
  return new StrandsLlamaCppModel(
    {
      ...(gpuLayers !== undefined ? { gpuLayers } : {}),
      ...(flashAttention !== undefined ? { flashAttention } : {}),
      modelId: llmOptions.model,
      ...(providerOptions.hfToken ? { hfToken: providerOptions.hfToken } : {}),
      gpu: providerOptions.gpu ?? "auto",
      ...(context !== undefined ? { context } : {}),
      ...(providerOptions.promptCache !== undefined
        ? { promptCache: providerOptions.promptCache }
        : {}),
      effort,
      ...(llmOptions.temperature !== undefined
        ? { temperature: llmOptions.temperature }
        : {}),
      ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
      ...(llmOptions.maxTokens !== undefined
        ? { maxTokens: llmOptions.maxTokens }
        : {}),
    },
    session,
  );
}
