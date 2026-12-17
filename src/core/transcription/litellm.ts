import type { TranscriptionProvider } from "./types.js";

import { realtime } from "./openai-compatible.js";

function wave(frames: Buffer[]) {
  const data = Buffer.concat(frames),
    h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return new Blob([Buffer.concat([h, data])], { type: "audio/wav" });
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
  const headers: Record<string, string> = key
    ? { Authorization: "Bearer " + key }
    : {};
  if (options.model === "gpt-live-transcribe")
    throw Error(
      "Select a file transcription model, e.g. whisper-1, or switch transport to live.",
    );
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({
    baseURL: base + "/v1",
    apiKey: key || "anonymous",
    maxRetries: 0,
    // A custom endpoint must never inherit OpenAI credentials or headers.
    fetch: (url, init) => fetch(url, { ...init, headers, redirect: "error" }),
  });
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
