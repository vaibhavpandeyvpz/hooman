import type { OpenAIModelConfig } from "@strands-agents/sdk/models/openai";
import type { Model } from "@strands-agents/sdk";
import type { LlmConfig } from "../config.js";
import type { ModelProvider } from "../models/index.js";
import { configuredLlmContext } from "../utils/metadata.js";
import { resolveCredentials } from "../secrets/config.js";

export type TitleModelFactory = () => Promise<Model>;

/** Use the provider’s normal off setting and never inherit live chat effort. */
export async function createTitleModel(
  current: LlmConfig,
  provider: ModelProvider,
): Promise<Model> {
  const maxTokens = Math.min(current.llmOptions.maxTokens ?? 64, 64);
  const model = await provider.create(
    await resolveCredentials(current.providerOptions),
    {
      ...current.llmOptions,
      // A short background completion needs only a small private KV sequence.
      ...(current.provider === "llama-cpp"
        ? { context: Math.min(4096, configuredLlmContext(current) ?? 4096) }
        : {}),
      maxTokens,
    },
  );
  // Responses normally requests encrypted reasoning for subsequent turns.
  // A title is a single request, so there is nothing to replay.
  if (
    current.provider === "openai" &&
    !(
      "api" in current.providerOptions && current.providerOptions.api === "chat"
    )
  ) {
    const { params }: OpenAIModelConfig = model.getConfig();
    const titleConfig: OpenAIModelConfig = {
      params: { ...params, include: null },
    };
    model.updateConfig(titleConfig);
  }
  return model;
}
