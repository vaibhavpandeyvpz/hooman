import type { ModelSession } from "../index.js";
import { StrandsMlxModel } from "./strands-mlx.js";
import { markTotalInclusiveInputUsage } from "../../utils/usage.js";
import type {
  MlxProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "../types.js";

/**
 * Strands {@link Model} backed by in-process Apple MLX via `mlex.js`
 * (Apple Silicon Metal GPU; supported architectures: Qwen2/Llama-shaped,
 * Qwen3, Qwen3.5 dense/MoE/vision, Gemma 4 text/multi-modal, NemotronH,
 * DharaAR). Any quantization scheme MLX ships loads — bf16/fp16, affine
 * 2–8 bit, mxfp4/mxfp8/nvfp4, and mixed per-layer checkpoints like OptiQ or
 * Google QAT. MLX-format weights (e.g. `mlx-community` repos) are fetched
 * from the Hugging Face Hub via `@huggingface/hub` into
 * `~/.hooman/cache/huggingface` on first use.
 */
export function create(
  providerOptions: MlxProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
  session?: ModelSession,
): StrandsMlxModel {
  // `undefined`/`null`/`false` all disable caching; an object (even `{}`)
  // enables it. Normalize `null` away since the internal model config only
  // distinguishes `MlxPromptCacheConfig | false`.
  const promptCache = providerOptions.promptCache;
  const model = new StrandsMlxModel(
    {
      modelId: llmOptions.model,
      ...(providerOptions.hfToken ? { hfToken: providerOptions.hfToken } : {}),
      ...(promptCache !== undefined
        ? { promptCache: promptCache === null ? false : promptCache }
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
  // mlex usage is OpenAI-style: promptTokens includes cachedTokens.
  markTotalInclusiveInputUsage(model);
  return model;
}
