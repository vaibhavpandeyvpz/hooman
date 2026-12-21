import { AudioProcess } from "../audio-cpp/process.js";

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
  const model = new AudioProcess(
    {
      type: "load",
      task: "asr",
      path,
      device: options.device!,
      family: options.family,
      threads: Number(options.threads),
      language: options.language || undefined,
      chunkSeconds: options.chunkSeconds
        ? Number(options.chunkSeconds)
        : undefined,
    },
    (text) => emit("status", text),
  );
  try {
    await model.open(signal);
    signal.throwIfAborted();
  } catch (error) {
    model.close();
    throw error;
  }
  let caption = "";
  let stopped = false;
  let queue = Promise.resolve();
  // The endpoint bounds each unconfirmed segment to 28 seconds. Retain
  // only that PCM until commit so a failed decoder can replay it locally.
  const frames: Int16Array[] = [];
  async function decode(
    command: { type: "append"; samples: Int16Array } | { type: "commit" },
  ): Promise<string> {
    let replay = false;
    while (!stopped) {
      try {
        if (replay) {
          const samples = new Int16Array(
            frames.reduce((n, frame) => n + frame.length, 0),
          );
          let offset = 0;
          for (const frame of frames) {
            samples.set(frame, offset);
            offset += frame.length;
          }
          const delta = await model.current.ask(
            { type: "append", samples },
            signal,
          );
          if (command.type === "append") return delta;
        }
        return await model.current.ask(command, signal);
      } catch (error) {
        if (stopped) return "";
        await model.recover(error, signal);
        caption = "";
        replay = true;
      }
    }
    return "";
  }
  return {
    get device() {
      return model.device;
    },
    commitTimeoutMs: 15000,
    send(frame) {
      const samples = frame.slice();
      queue = queue
        .then(async () => {
          if (stopped) return;
          frames.push(samples);
          const delta = await decode({ type: "append", samples });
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
      if (!frames.length || stopped) return "";
      try {
        return await decode({ type: "commit" });
      } finally {
        frames.length = 0;
        caption = "";
      }
    },
    async reset() {
      await queue;
      if (frames.length && !stopped)
        await model.current.ask({ type: "reset" }, signal);
      frames.length = 0;
      caption = "";
    },
    stop() {
      if (stopped) return;
      stopped = true;
      frames.length = 0;
      model.close();
    },
  };
};
