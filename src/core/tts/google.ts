import { supportsStreaming } from "./settings.js";
import wavefile from "wavefile";
import type { Settings, Synthesize } from "./types.js";
import type { GoogleProviderOptions } from "../models/types.js";

export function google(
  speech: Settings,
  options: GoogleProviderOptions,
): Synthesize {
  return async function* (text, signal) {
    const { TextToSpeechClient } = await import("@google-cloud/text-to-speech");
    signal.throwIfAborted();
    const client = new TextToSpeechClient({ projectId: options.project });
    const voice = {
      languageCode: speech.language,
      name: [speech.language, speech.model, speech.voice].join("-"),
    };
    const audio = {
      audioEncoding: "PCM" as const,
      sampleRateHertz: 24000,
      speakingRate: speech.speed,
    };
    try {
      if (speech.streaming && supportsStreaming(speech)) {
        const stream = client.streamingSynthesize({ timeout: 30000 });
        const abort = () => stream.cancel();
        signal.addEventListener("abort", abort, { once: true });
        try {
          stream.write({
            streamingConfig: { voice, streamingAudioConfig: audio },
          });
          stream.end({ input: { text } });
          for await (const frame of stream)
            if (frame.audioContent) yield frame.audioContent;
        } finally {
          signal.removeEventListener("abort", abort);
        }
      } else {
        // Unary synthesis uses LINEAR16 (a WAV container), unlike streaming PCM.
        const [result] = await client.synthesizeSpeech(
          {
            input: { text },
            voice,
            audioConfig: { ...audio, audioEncoding: "LINEAR16" },
          },
          { timeout: 30000 },
        );
        signal.throwIfAborted();
        if (result.audioContent) {
          const wav = new wavefile.WaveFile();
          wav.fromBuffer(
            typeof result.audioContent === "string"
              ? Buffer.from(result.audioContent, "base64")
              : result.audioContent,
          );
          if ("samples" in wav.data && wav.data.samples instanceof Uint8Array)
            yield wav.data.samples;
        }
      }
    } finally {
      await client.close();
    }
  };
}
