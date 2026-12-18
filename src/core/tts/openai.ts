import type { OpenAIProviderOptions } from "../models/types.js";
import { voiceClient } from "../voice/openai.js";
import type { Settings, Synthesize } from "./types.js";

// LiteLLM accepts the same wire format, with the configured deployment alias.
export async function openai(
  settings: Settings,
  options: OpenAIProviderOptions,
): Promise<Synthesize> {
  const client = await voiceClient(options);
  return async function* (input, signal) {
    const { model, voice, instructions, speed } = settings;
    const response = await client.audio.speech.create(
      { input, model, voice, instructions, speed, response_format: "pcm" },
      { signal },
    );
    if (
      !response.ok ||
      !response.body ||
      /json|text\/|mpeg|wav/i.test(response.headers.get("content-type") ?? "")
    ) {
      await response.body?.cancel();
      throw Error("Speech HTTP " + response.status);
    }
    yield* response.body;
  };
}
