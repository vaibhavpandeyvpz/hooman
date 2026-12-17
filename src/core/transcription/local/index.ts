import { Worker } from "node:worker_threads";
import { existsSync } from "node:fs";
import { resolveDevice } from "./device.js";
import { localModel } from "./catalog.js";
import { modelDirectory } from "./model-files.js";
import type { TranscriptionProvider } from "../types.js";

export const create: TranscriptionProvider["create"] = async (
  options,
  { emit, signal, fail },
) => {
  const model = localModel(options);
  const selected = resolveDevice(options.device);
  if (options.device === "cuda") {
    const { installCuda } = await import("./cuda.js");
    await installCuda(emit, signal);
  }
  signal.throwIfAborted();
  const waitForDownload = !!model && !existsSync(modelDirectory(model));
  const waitForReady = waitForDownload || selected === "cuda";
  const worker = new Worker(
    new URL(
      import.meta.url.endsWith(".ts") ? "./decoder.ts" : "./decoder.js",
      import.meta.url,
    ),
    { workerData: { options: { ...options, device: selected } } },
  );
  let device = "cpu";
  const ready = Promise.withResolvers<void>();
  let finish: ReturnType<typeof Promise.withResolvers<string>> | undefined;
  let reset: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let loaded = false,
    queued = 0,
    closed = false;
  function close() {
    if (closed) return;
    closed = true;
    const reason = signal.reason ?? Error("Decoder closed.");
    ready.reject(reason);
    finish?.reject(reason);
    reset?.reject(reason);
    void worker.terminate();
  }
  function error(e: Error) {
    if (closed) return;
    fail(e);
    close();
  }
  worker
    .on("error", error)
    .on("exit", () => error(Error("Local decoder stopped.")));

  worker.on("message", ({ type, text }) => {
    if (closed) return;
    switch (type) {
      case "ready":
        device = text;
        loaded = true;
        ready.resolve();
        break;
      case "reset":
        reset?.resolve();
        reset = undefined;
        break;
      case "final":
        finish?.resolve(text);
        finish = undefined;
        break;
      case "partial":
        if (!reset) emit(type, text);
        break;
      case "status":
        if (waitForReady) emit(type, text);
        break;
    }
  });
  signal.addEventListener("abort", close, { once: true });
  if (waitForReady) await ready.promise;
  else void ready.promise.catch(() => {});
  return {
    get loading() {
      return !loaded;
    },
    get device() {
      return device;
    },
    send(frame) {
      // Bound the startup queue to 15 seconds of 20 ms PCM frames.
      if (!loaded && ++queued > 750)
        throw Error("Model startup took too long. Repeat the request.");
      worker.postMessage(frame);
    },
    commit() {
      finish = Promise.withResolvers<string>();
      worker.postMessage("finish");
      return finish.promise;
    },
    reset() {
      reset = Promise.withResolvers<void>();
      worker.postMessage("reset");
      return reset.promise;
    },
    stop: close,
  };
};
