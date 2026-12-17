import { readApiKey } from "../secrets/api-key.js";
import type { Settings, Synthesize } from "./types.js";

export async function elevenlabs(t: Settings): Promise<Synthesize> {
  const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");
  const client = new ElevenLabsClient({
    apiKey: await readApiKey(t.secret!),
  });
  return async function* (text, signal) {
    signal.throwIfAborted();
    const { speed, stability, similarityBoost, style } = t;
    const request = {
      text,
      modelId: t.model,
      outputFormat: "pcm_24000" as const,
      voiceSettings: { speed, stability, similarityBoost, style },
    };
    const options = { abortSignal: signal, maxRetries: 0 };
    const speech = client.textToSpeech;
    yield* await (t.streaming
      ? speech.stream(t.voice, request, options)
      : speech.convert(t.voice, request, options));
  };
}
