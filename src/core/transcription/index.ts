import type { Kind, ResolvedTranscription } from "./settings.js";
import type { TranscriptionContext, TranscriptionProvider } from "./types.js";

export const transcriptionProviders: Record<
  Kind,
  () => Promise<TranscriptionProvider>
> = {
  bedrock: () => import("./bedrock.js"),
  deepgram: () => import("./deepgram.js"),
  local: () => import("./local/index.js"),
  "google-cloud": () => import("./google.js"),
  gemini: () => import("./gemini.js"),
  openai: () => import("./openai.js"),
  litellm: () => import("./litellm.js"),
};

export async function createTranscription(
  model: ResolvedTranscription,
  context: TranscriptionContext,
) {
  const provider = await transcriptionProviders[model.kind]();
  context.signal.throwIfAborted();
  const { secret, ...options } = model.options;
  if (secret) {
    const { readApiKey } = await import("../secrets/api-key.js");
    options.apiKey = await readApiKey(secret);
    context.signal.throwIfAborted();
  }
  return provider.create(options, context);
}
