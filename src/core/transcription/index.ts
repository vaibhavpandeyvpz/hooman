import { resolveCredentials, resolveValues } from "../secrets/config.js";
import type { Kind, ResolvedTranscription } from "./settings.js";
import type { TranscriptionContext, TranscriptionProvider } from "./types.js";

export const transcriptionProviders: Record<
  Kind,
  () => Promise<TranscriptionProvider>
> = {
  bedrock: () => import("./bedrock.js"),
  deepgram: () => import("./deepgram.js"),
  "audio-cpp": () => import("./audio-cpp.js"),
  "google-cloud": () => import("./google.js"),
  gemini: () => import("./gemini.js"),
  openai: () => import("./openai.js"),
};

export async function createTranscription(
  model: ResolvedTranscription,
  context: TranscriptionContext,
) {
  const provider = await transcriptionProviders[model.kind]();
  context.signal.throwIfAborted();
  const options = await resolveCredentials(model.options);
  const headers = model.headers
    ? await resolveValues(model.headers)
    : undefined;
  context.signal.throwIfAborted();
  return provider.create(options, { ...context, headers });
}
