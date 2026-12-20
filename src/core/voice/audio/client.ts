import { fork, type ChildProcess } from "node:child_process";
import {
  emitModelDownloadProgress,
  type ModelDownloadProgress,
} from "../../utils/download-progress.js";
import type { VoiceEvent } from "../types.js";
import type { ResolvedTranscription } from "../../transcription/settings.js";

type WorkerEvent =
  | { type: "download"; progress: ModelDownloadProgress }
  | VoiceEvent
  | { type: "parked" }
  | { type: "reusable" };
type Listener = (e: VoiceEvent) => void;

function spawnAudio() {
  const dev = import.meta.url.endsWith(".ts");
  return fork(
    new URL(dev ? "./worker.ts" : "./worker.js", import.meta.url),
    [],
    {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: dev ? ["--import", import.meta.resolve("tsx")] : [],
      serialization: "advanced",
      cwd: process.env.SystemRoot || "/",
    },
  );
}

// Keep the process only after it confirms that capture stopped and the
// recognizer reset. A replacement never inherits an in-flight utterance.
export class AudioWorker {
  private download?: ModelDownloadProgress;
  private child?: ChildProcess;
  private listener?: Listener;
  private timer?: NodeJS.Timeout;
  private parked = false;
  private restart?: () => void;
  private reusable = false;
  private key?: string;

  start(model: ResolvedTranscription, listener: Listener) {
    const key = JSON.stringify(model);
    // A rapid toggle can arrive while the native recorder is still closing.
    // Leave the old listener detached until the worker confirms a clean reset.
    if (
      key === this.key &&
      this.child?.connected &&
      !this.listener &&
      this.reusable &&
      !this.parked
    ) {
      this.restart = () => {
        this.restart = undefined;
        try {
          this.start(model, listener);
        } catch {
          listener({ type: "error", text: "Could not restart voice." });
        }
      };
      return;
    }
    if (this.key !== key || !this.parked || !this.child?.connected)
      this.dispose();
    clearTimeout(this.timer);
    this.parked = this.reusable = false;
    this.key = key;
    this.listener = listener;
    if (!this.child) {
      const child = (this.child = spawnAudio());
      const failed = () => {
        if (child !== this.child) return;
        const notify = this.listener;
        const restart = this.restart;
        this.dispose();
        if (restart) return restart();
        notify?.({
          type: "error",
          text: "Voice process stopped. Check microphone access and speech model installation.",
        });
      };
      child.once("exit", failed).on("error", failed);
      child.on("message", (e: WorkerEvent) => {
        if (child !== this.child) return;
        if (e.type === "download") {
          this.download =
            e.progress.status === "downloading" ? e.progress : undefined;
          emitModelDownloadProgress(e.progress);
        } else if (e.type === "reusable") this.reusable = true;
        else if (e.type === "parked") {
          if (this.listener) return;
          clearTimeout(this.timer);
          this.parked = true;
          if (this.restart) return this.restart();
          child.unref();
          child.channel?.unref();
          this.timer = setTimeout(() => this.dispose(), 90000).unref();
        } else this.listener?.(e);
      });
    }
    this.child.ref();
    this.child.channel?.ref();
    this.child.send(model);
  }
  reference(reference: Uint8Array | null) {
    if (this.listener && this.child?.connected) this.child.send({ reference });
  }
  pause() {
    this.restart = undefined;
    if (!this.listener) return;
    this.listener = undefined;
    if (!this.reusable || !this.child?.connected) return this.dispose();
    this.timer = setTimeout(() => {
      const restart = this.restart;
      this.dispose();
      restart?.();
    }, 1000);
    this.child.send("park");
  }
  dispose() {
    if (this.download) {
      emitModelDownloadProgress({
        ...this.download,
        status: "error",
        error: "Download cancelled.",
      });
      this.download = undefined;
    }
    this.restart = undefined;
    this.key = undefined;
    clearTimeout(this.timer);
    const child = this.child;
    this.child = undefined;
    this.listener = undefined;
    if (!child || child.exitCode !== null) return;
    if (child.connected) child.send("stop");
    const timer = setTimeout(() => child.kill(), 500).unref();
    child.once("exit", () => clearTimeout(timer));
  }
}
