import { fork } from "node:child_process";
import { on } from "node:events";
import type { Settings, Synthesize } from "../types.js";
import type { Request, Response } from "../../audio-cpp/speech-worker.js";

// Isolate ggml from chat and recognition. A native CUDA error can abort
// the entire process even when the Node binding uses a worker thread.
function speechWorker() {
  const dev = import.meta.url.endsWith(".ts");
  const child = fork(
    new URL(
      dev
        ? "../../audio-cpp/speech-worker.ts"
        : "../../audio-cpp/speech-worker.js",
      import.meta.url,
    ),
    [],
    {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      serialization: "advanced",
      execArgv: dev ? ["--import", import.meta.resolve("tsx")] : [],
      cwd: process.env.SystemRoot || "/",
    },
  );
  const lifetime = new AbortController();
  child.on("error", (error) => lifetime.abort(error));
  child.once("exit", () =>
    lifetime.abort(
      Error(
        "audio.cpp speech process stopped. Check the selected device and available memory.",
      ),
    ),
  );
  async function* run(
    request: Exclude<Request, { type: "cancel" }>,
    signal: AbortSignal,
  ) {
    const id = request.type === "load" ? 0 : request.id;
    const combined = AbortSignal.any([signal, lifetime.signal]);
    combined.throwIfAborted();
    const messages = on(child, "message", { signal: combined });
    let complete = false;
    try {
      child.send(request);
      for await (const [message] of messages) {
        combined.throwIfAborted();
        const event = message as Response;
        if (event.id !== id) continue;
        if (event.error) throw Error(event.error);
        if (!event.data) {
          complete = true;
          return;
        }
        yield event.data;
      }
    } catch (error) {
      lifetime.signal.throwIfAborted();
      throw error;
    } finally {
      if (!complete && id && child.connected)
        child.send({ type: "cancel", id });
    }
  }
  return {
    run,
    close() {
      if (child.connected) child.disconnect();
      const timer = setTimeout(() => child.kill(), 1000).unref();
      child.once("exit", () => clearTimeout(timer));
    },
  };
}

export function audioCpp(settings: Settings): Synthesize {
  const { model, voice, voiceFile, device, threads, speed, language, family } =
    settings;
  let worker: ReturnType<typeof speechWorker> | undefined;
  let id = 0;
  async function open(signal: AbortSignal, status: (text: string) => void) {
    const { prepareAudioModel } = await import("../../audio-cpp/runtime.js");
    const path = await prepareAudioModel(
      model,
      device ?? "best",
      signal,
      status,
      { voice, voiceFile },
    );
    const worker = speechWorker();
    try {
      await worker
        .run(
          {
            type: "load",
            path,
            family,
            device: device ?? "best",
            threads: threads ?? 4,
          },
          signal,
        )
        .next();
      signal.throwIfAborted();
      return worker;
    } catch (error) {
      worker.close();
      throw error;
    }
  }
  const synthesize: Synthesize = async function* (text, signal) {
    const session = worker;
    const current = session ?? (await open(signal, () => {}));
    try {
      yield* current.run(
        {
          type: "speak",
          id: ++id,
          text,
          voice: voice || undefined,
          language,
          speed,
        },
        signal,
      );
    } finally {
      if (!session) current.close();
    }
  };
  synthesize.prepare = async (signal, status) => {
    worker ??= await open(signal, status);
  };
  synthesize.close = async () => {
    worker?.close();
    worker = undefined;
  };
  return synthesize;
}
