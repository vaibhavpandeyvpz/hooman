import {
  loadModel,
  type AudioModel,
  type RealtimeTranscription,
} from "audio-cpp-node";

export type Request =
  | {
      type: "load";
      task: "asr" | "tts";
      language?: string;
      chunkSeconds?: number;
      path: string;
      family?: string;
      device: string;
      threads: number;
    }
  | {
      type: "speak";
      id: number;
      text: string;
      voice?: string;
      language?: string;
      speed?: number;
    }
  | { type: "append"; samples: Int16Array }
  | { type: "commit" | "reset" }
  | { type: "cancel"; id: number };
export type Response = {
  id: number;
  data?: Uint8Array;
  result?: string;
  error?: string;
};

let model: AudioModel | undefined;
let recognition: Extract<Request, { type: "load" }> | undefined;
let turn: RealtimeTranscription | undefined;
let released = Promise.resolve();
let active: { id: number; controller: AbortController } | undefined;
function send(message: Response) {
  if (process.connected) process.send?.(message);
}
process.on("disconnect", () => {
  active?.controller.abort();
  void released.then(() => model?.close()).finally(() => process.exit());
});
process.on("message", async (request: Request) => {
  const id = "id" in request ? request.id : 0;
  let result: string | undefined;
  let release: (() => void) | undefined;
  try {
    if (request.type === "load") {
      model = await loadModel(request.path, {
        backend: request.device,
        family: request.family,
        threads: request.threads,
      });
      if (!process.connected) return await model.close();
      result = (await model.backend(request.task, true)).backend;
      if (request.task === "asr") recognition = request;
    } else if (request.type === "append") {
      if (!model || !recognition)
        throw Error("Transcription model is not ready.");
      turn ??= await model.realtime({
        sampleRate: 16000,
        language: recognition.language,
        ...(recognition.chunkSeconds
          ? { options: { audio_chunk_duration_sec: recognition.chunkSeconds } }
          : {}),
      });
      result = await turn.append(request.samples);
    } else if (request.type === "commit" || request.type === "reset") {
      const current = turn;
      turn = undefined;
      if (current) {
        if (request.type === "reset") await current.clear();
        else result = (await current.commit()).text;
      }
    } else if (request.type === "cancel") {
      if (active?.id === id) active.controller.abort();
      return;
    } else if (request.type === "speak") {
      if (!model) throw Error("Speech model is not ready.");
      const { text, voice, language, speed } = request;
      const controller = new AbortController();
      active?.controller.abort();
      active = { id, controller };
      // Cancellation wakes the native stream, but the binding only frees its
      // stream slot when the previous iterator has finished unwinding.
      const previous = released;
      const done = Promise.withResolvers<void>();
      released = done.promise;
      release = done.resolve;
      await previous;
      controller.signal.throwIfAborted();
      for await (const chunk of model.speechStream(text, {
        voice,
        language,
        speed,
        signal: controller.signal,
      })) {
        if (
          chunk.sampleRate !== 24000 ||
          chunk.channels !== 1 ||
          chunk.format !== "pcm"
        )
          throw Error("Expected 24 kHz mono PCM from audio.cpp.");
        send({ id, data: chunk.data });
      }
    }
    send({ id, result });
  } catch (error) {
    send({
      id,
      error: error instanceof Error ? error.message : "audio.cpp failed.",
    });
  } finally {
    release?.();
    if (active?.id === id && request.type === "speak") active = undefined;
  }
});
