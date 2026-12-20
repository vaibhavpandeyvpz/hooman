import type { Model, BaseModelConfig } from "@strands-agents/sdk";
import type { LlmOptions, ProviderOptions, ReasoningEffort } from "./types.js";
import { StrandsMlxModel } from "./mlx/strands-mlx.js";
import { StrandsLlamaCppModel } from "./llama-cpp/strands-llama-cpp.js";

export async function releaseModelContext(model: Model): Promise<void> {
  if (model instanceof StrandsLlamaCppModel || model instanceof StrandsMlxModel)
    await model.releaseContext();
}

/** A local context can be smaller than the model's advertised window. */
export function modelContextWindow(
  model: Model,
  declared?: number,
): number | undefined {
  return model instanceof StrandsLlamaCppModel
    ? (model.getConfig().contextWindowLimit ?? declared)
    : declared;
}

export type ModelSession = { sessionsRoot: string; sessionId: string };

export type ModelProvider = {
  create(
    providerOptions: ProviderOptions,
    llmOptions: LlmOptions,
    effort?: ReasoningEffort,
    session?: ModelSession,
  ): Model<BaseModelConfig> | Promise<Model<BaseModelConfig>>;
};

export const modelProviders: Record<string, () => Promise<ModelProvider>> = {
  anthropic: () => import("./anthropic.js"),
  azure: () => import("./azure.js"),
  bedrock: () => import("./bedrock.js"),
  google: () => import("./google.js"),
  groq: () => import("./groq.js"),
  "llama-cpp": () => import("./llama-cpp/index.js"),
  minimax: () => import("./minimax.js"),
  mlx: () => import("./mlx/index.js"),
  moonshot: () => import("./moonshot.js"),
  ollama: () => import("./ollama/index.js"),
  openai: () => import("./openai.js"),
  openrouter: () => import("./openrouter.js"),
  xai: () => import("./xai.js"),
};
