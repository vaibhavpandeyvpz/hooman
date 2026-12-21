import childProcess from "node:child_process";
import { on } from "node:events";
import type { Request, Response } from "./worker.js";

type Load = Extract<Request, { type: "load" }>;
type Operation = Exclude<Request, { type: "cancel" }>;

class AllocationError extends Error {
  constructor(readonly reservation: boolean) {
    super(
      "audio.cpp could not allocate CUDA memory. Free GPU memory or select CPU for voice.",
    );
  }
}

// A ggml abort kills every worker thread in its process. Keep each model in
// its own child, including when transcription is used outside voice capture.
function spawnModel() {
  const dev = import.meta.url.endsWith(".ts");
  const child = childProcess.fork(
    new URL(dev ? "./worker.ts" : "./worker.js", import.meta.url),
    [],
    {
      stdio: ["ignore", "ignore", "pipe", "ipc"],
      serialization: "advanced",
      execArgv: dev ? ["--import", import.meta.resolve("tsx")] : [],
      cwd: process.env.SystemRoot || "/",
    },
  );
  const lifetime = new AbortController();
  // Wait for close so the diagnostic is drained even on a native abort.
  let tail = "";
  child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
    tail = (tail + chunk).slice(-4096);
  });
  child.on("error", (error) => lifetime.abort(error));
  child.once("close", () => {
    const reservation = tail.includes("cuMemAddressReserve(");
    lifetime.abort(
      reservation ||
        /CUDA error: out of memory|cudaMalloc.*out of memory/i.test(tail)
        ? new AllocationError(reservation)
        : Error(
            "audio.cpp process stopped. Check the selected device and available memory.",
          ),
    );
    tail = "";
  });
  async function* run(request: Operation, signal: AbortSignal) {
    const id = request.type === "speak" ? request.id : 0;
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
          return event.result ?? "";
        }
        yield event.data;
      }
      throw Error("Missing audio.cpp response.");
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
    async ask(
      request: Exclude<Operation, { type: "speak" }>,
      signal: AbortSignal,
    ) {
      const result = await run(request, signal).next();
      if (!result.done) throw Error("Unexpected audio.cpp stream.");
      return result.value;
    },
    close() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      if (child.connected) child.disconnect();
      const timer = setTimeout(() => child.kill(), 1000).unref();
      child.once("exit", () => clearTimeout(timer));
    },
  };
}

export class AudioProcess {
  private worker?: ReturnType<typeof spawnModel>;
  private retried = false;
  private closed = false;
  device = "";
  constructor(
    private readonly config: Load,
    private readonly status: (text: string) => void,
  ) {}

  async open(signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.closed) throw Error("audio.cpp session closed.");
    const worker = (this.worker = spawnModel());
    try {
      this.device = await worker.ask(this.config, signal);
    } catch (error) {
      await this.recover(error, signal);
    }
  }

  // Retry a failed virtual address reservation once in a fresh address
  // space. Only automatic selection may switch devices, once per session.
  async recover(error: unknown, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (this.closed || !(error instanceof AllocationError)) throw error;
    const { device } = this.config;
    if (device !== "best" && device !== "cuda") throw error;
    if (error.reservation && !this.retried) {
      this.retried = true;
      this.status("Retrying audio.cpp on CUDA…");
    } else if (device === "best") {
      this.config.device = "cpu";
      this.status("CUDA allocation failed. Switching audio.cpp to CPU…");
    } else throw error;
    this.worker?.close();
    await this.open(signal);
  }

  get current() {
    if (!this.worker || this.closed) throw Error("audio.cpp session closed.");
    return this.worker;
  }

  close() {
    this.closed = true;
    this.worker?.close();
    this.worker = undefined;
  }
}
