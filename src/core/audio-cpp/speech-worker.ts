import { loadModel, type AudioModel } from "audio-cpp-node";

export type Request =
  | {
      type: "load";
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
  | { type: "cancel"; id: number };
export type Response = { id: number; data?: Uint8Array; error?: string };

let model: AudioModel | undefined;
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
  const id = request.type === "load" ? 0 : request.id;
  let release: (() => void) | undefined;
  try {
    if (request.type === "load") {
      model = await loadModel(request.path, {
        backend: request.device,
        family: request.family,
        threads: request.threads,
      });
      if (!process.connected) return await model.close();
      await model.backend("tts", true);
    } else if (request.type === "cancel") {
      if (active?.id === id) active.controller.abort();
      return;
    } else {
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
    send({ id });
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
