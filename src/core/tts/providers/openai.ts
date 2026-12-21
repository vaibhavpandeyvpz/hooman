import type { OpenAIProviderOptions } from "../../models/types.js";
import { selectTransport } from "../transport.js";
import { realtime } from "../realtime/openai.js";
import { resolveCredentials } from "../../secrets/config.js";
import { resolvedVoiceClient } from "../../voice/openai.js";
import type { Settings, Synthesize } from "../types.js";

// LiteLLM accepts the same wire format, with the configured deployment alias.
export async function openai(
  settings: Settings,
  options: OpenAIProviderOptions,
): Promise<Synthesize> {
  const resolved = await resolveCredentials(options);
  const client = await resolvedVoiceClient(resolved);
  const speech: Synthesize = async function* (input, signal) {
    const { model, voice, instructions, speed } = settings;
    const response = await client.audio.speech.create(
      {
        input,
        model,
        voice: voice || "alloy",
        instructions,
        speed,
        response_format: "pcm",
      },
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
  return selectTransport(
    settings.transport,
    speech,
    realtime(settings, resolved),
  );
}
