import { resolveCredential } from "../../secrets/config.js";
import { readApiKey } from "../../secrets/api-key.js";
import type { Settings, Synthesize } from "../types.js";

export async function elevenlabs(
  settings: Settings,
  apiKey?: string,
): Promise<Synthesize> {
  const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");
  const client = new ElevenLabsClient({
    apiKey: apiKey
      ? await resolveCredential(apiKey)
      : await readApiKey(settings.secret!),
  });
  return async function* (text, signal) {
    signal.throwIfAborted();
    const { speed, stability, similarityBoost, style } = settings;
    const request = {
      text,
      modelId: settings.model,
      outputFormat: "pcm_24000" as const,
      voiceSettings: { speed, stability, similarityBoost, style },
    };
    const options = { abortSignal: signal, maxRetries: 0 };
    const speech = client.textToSpeech;
    yield* await (settings.streaming
      ? speech.stream(settings.voice, request, options)
      : speech.convert(settings.voice, request, options));
  };
}
