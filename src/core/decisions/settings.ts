import { supportsOpenAiVoice } from "../voice/provider.js";
import { z } from "zod";

export const DecisionSchema = z.strictObject({
  provider: z.string().min(1),
  model: z.string().trim().min(1),
});
export type DecisionSettings = z.infer<typeof DecisionSchema>;
type Provider = { name: string; provider: string; options: object };

export function supportsDecisions(provider: Provider) {
  if (provider.provider === "google") {
    if ("auth" in provider.options && provider.options.auth === "adc")
      return (
        !("location" in provider.options) ||
        ["global", "us", "eu"].includes(
          String(provider.options.location ?? "global"),
        )
      );
    return true;
  }
  return supportsOpenAiVoice(provider);
}
export function decisionModel(provider: Provider) {
  return provider.provider === "google" ? "gemini-decision-2" : "gpt-6-luna";
}
export function decisionProvider<T extends Provider>(
  settings: DecisionSettings,
  providers: readonly T[],
) {
  const provider = providers.find(
    (provider) => provider.name === settings.provider,
  );
  if (!provider || !supportsDecisions(provider))
    throw Error(
      "Choose a saved Google (global, us or eu) or OpenAI provider, including LiteLLM over HTTPS or loopback.",
    );
  return provider;
}
