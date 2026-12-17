import { supportsOpenAiVoice } from "../voice/provider.js";
import { z } from "zod";

export const DecisionSchema = z.strictObject({
  provider: z.string().min(1),
  model: z.string().trim().min(1),
});
export type DecisionSettings = z.infer<typeof DecisionSchema>;
type Provider = { name: string; provider: string; options: object };

export function supportsDecisions(p: Provider) {
  if (p.provider === "google") {
    if ("auth" in p.options && p.options.auth === "adc")
      return (
        !("location" in p.options) ||
        ["global", "us", "eu"].includes(String(p.options.location ?? "global"))
      );
    return true;
  }
  return supportsOpenAiVoice(p);
}
export function decisionModel(p: Provider) {
  return p.provider === "google" ? "gemini-decision-2" : "gpt-6-luna";
}
export function decisionProvider<T extends Provider>(
  settings: DecisionSettings,
  providers: readonly T[],
) {
  const p = providers.find((p) => p.name === settings.provider);
  if (!p || !supportsDecisions(p))
    throw Error(
      "Choose a saved Google (global, us or eu) or OpenAI provider, including LiteLLM over HTTPS or loopback.",
    );
  return p;
}
