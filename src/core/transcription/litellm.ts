import wavefile from "wavefile";
import { resolvedVoiceClient } from "../voice/openai.js";
import type { TranscriptionProvider } from "./types.js";

import { realtime } from "./openai-compatible.js";

function wave(frames: Buffer[]) {
  const data = Buffer.concat(frames);
  const wav = new wavefile.WaveFile();
  wav.fromScratch(
    1,
    16000,
    "16",
    new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2),
  );
  return new Blob([Uint8Array.from(wav.toBuffer())], { type: "audio/wav" });
}
export const create: TranscriptionProvider["create"] = async (
  options,
  context,
) => {
  const { signal } = context;
  const base = options.baseURL!.replace(/\/+$/, "").replace(/\/v1$/, "");
  const key = options.apiKey;
  if (options.transport !== "file")
    return realtime({ base, model: options.model!, key, proxy: true }, context);
  if (options.model === "gpt-live-transcribe")
    throw Error(
      "Select a file transcription model, e.g. whisper-1, or switch transport to live.",
    );
  const { default: OpenAI } = await import("openai-voice");
  const client = await resolvedVoiceClient({ apiKey: key, baseURL: base });
  const frames: Buffer[] = [];
  return {
    send(f) {
      frames.push(
        Buffer.from(new Uint8Array(f.buffer, f.byteOffset, f.byteLength)),
      );
    },
    async commit() {
      try {
        const file = new File([wave(frames.splice(0))], "voice.wav", {
          type: "audio/wav",
        });
        const result = await client.audio.transcriptions.create(
          { model: options.model!, file },
          { signal },
        );
        const data = typeof result === "string" ? JSON.parse(result) : result;
        return data.text.trim();
      } catch (error) {
        signal.throwIfAborted();
        const status =
          error instanceof OpenAI.APIError ? error.status : undefined;
        throw Error(
          "LiteLLM file transcription failed" +
            (status ? " (" + status + ")" : "") +
            ".",
        );
      }
    },
    stop() {
      frames.length = 0;
    },
  };
};
