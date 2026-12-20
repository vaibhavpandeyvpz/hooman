import { loadModel, type RealtimeTranscription } from "audio-cpp-node";

import { prepareAudioModel } from "../audio-cpp/runtime.js";
import type { TranscriptionProvider } from "./types.js";

export const create: TranscriptionProvider["create"] = async (
  options,
  { signal, emit, fail },
) => {
  const path = await prepareAudioModel(
    options.model!,
    options.device!,
    signal,
    (text) => emit("status", text),
  );
  const model = await loadModel(path, {
    backend: options.device,
    family: options.family,
    threads: Number(options.threads),
  });
  let device: string;
  try {
    device = (await model.backend("asr", true)).backend;
    signal.throwIfAborted();
  } catch (error) {
    await model.close();
    throw error;
  }
  let turn: RealtimeTranscription | undefined;
  let caption = "";
  let stopped = false;
  let queue = Promise.resolve();
  // The endpoint bounds segments to 28 seconds and waits for commit before
  // sending another. Serialize async appends on that same turn.
  return {
    device,
    commitTimeoutMs: 15000,
    send(frame) {
      const samples = frame.slice();
      queue = queue
        .then(async () => {
          if (stopped) return;
          turn ??= await model.realtime({
            sampleRate: 16000,
            language: options.language || undefined,
            signal,
            ...(options.chunkSeconds
              ? {
                  options: {
                    audio_chunk_duration_sec: Number(options.chunkSeconds),
                  },
                }
              : {}),
          });
          const delta = await turn.append(samples);
          if (delta && !stopped) emit("partial", (caption += delta));
        })
        .catch((error) => {
          if (!stopped && !signal.aborted)
            fail(
              error instanceof Error
                ? error
                : Error("audio.cpp transcription failed."),
            );
        });
    },
    async commit() {
      await queue;
      if (!turn || stopped) return "";
      const current = turn;
      turn = undefined;
      caption = "";
      return (await current.commit()).text;
    },
    async reset() {
      await queue;
      await turn?.clear();
      turn = undefined;
      caption = "";
    },
    stop() {
      if (stopped) return;
      stopped = true;
      void model.close().catch(() => {});
    },
  };
};
