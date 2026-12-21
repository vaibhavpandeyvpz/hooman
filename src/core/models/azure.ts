import { createAzure, azure } from "@ai-sdk/azure";
import type { AzureOpenAIProviderSettings } from "@ai-sdk/azure";
import { VercelModel } from "@strands-agents/sdk/models/vercel";
import type { VercelModelConfig } from "@strands-agents/sdk/models/vercel";
import type {
  AzureProviderOptions,
  LlmOptions,
  ReasoningEffort,
} from "./types.js";
import { supportsNoEffort } from "./reasoning.js";
import { markTotalInclusiveInputUsage } from "../utils/usage.js";

export type AzureModelParams = AzureProviderOptions & LlmOptions;

export function create(
  providerOptions: AzureProviderOptions,
  llmOptions: LlmOptions,
  effort?: ReasoningEffort,
): VercelModel {
  const settings = Object.fromEntries(
    Object.entries({
      resourceName: providerOptions.resourceName,
      baseURL: providerOptions.baseURL,
      apiKey: providerOptions.apiKey,
      headers: providerOptions.headers,
      apiVersion: providerOptions.apiVersion,
      useDeploymentBasedUrls: providerOptions.useDeploymentBasedUrls,
    }).filter((entry) => entry[1] !== undefined),
  ) as AzureOpenAIProviderSettings;
  const provider =
    Object.keys(settings).length > 0 ? createAzure(settings) : azure;
  // Azure deployment names are arbitrary. Without forceReasoning the SDK
  // silently drops both settings for aliases it cannot identify by prefix.
  const azureOptions = effort
    ? {
        forceReasoning: true,
        reasoningEffort: effort,
        reasoningSummary: "auto",
      }
    : supportsNoEffort(llmOptions.model)
      ? { forceReasoning: true, reasoningEffort: "none" }
      : undefined;
  const config: Partial<VercelModelConfig> = {
    ...(llmOptions.temperature !== undefined
      ? { temperature: llmOptions.temperature }
      : {}),
    ...(llmOptions.topP !== undefined ? { topP: llmOptions.topP } : {}),
    ...(llmOptions.maxTokens !== undefined
      ? { maxTokens: llmOptions.maxTokens }
      : {}),
    ...(azureOptions ? { providerOptions: { azure: azureOptions } } : {}),
  };
  const model = new VercelModel({
    provider: provider(llmOptions.model),
    ...config,
  });
  // Azure OpenAI reports input tokens inclusive of cached tokens.
  markTotalInclusiveInputUsage(model);
  return model;
}
