import { fork, type ChildProcess } from "node:child_process";

import type { Patch } from "./regions.js";

export type Frame = {
  id?: string;
  patch?: Patch;
  compared?: boolean;
  key: string;
  at: number;
  bytes: Buffer;
};
export class FrameCache {
  private latest?: Frame;
  private startAt?: number;
  private key?: string;
  private changed = false;
  begin(now = Date.now()) {
    this.startAt = now;
    this.key =
      this.latest && now - this.latest.at < 1000 ? this.latest.key : undefined;
    this.changed = false;
  }
  update(frame: Frame | null) {
    this.latest = frame ?? undefined;
    if (this.startAt === undefined || (frame && frame.at < this.startAt))
      return;
    if (!frame || (this.key && frame.key !== this.key)) this.changed = true;
    if (frame) this.key = frame.key;
  }
  take(now = Date.now()) {
    const frame = this.latest;
    const valid =
      this.startAt !== undefined &&
      !this.changed &&
      frame &&
      frame.at >= this.startAt &&
      now - frame.at <= 650;
    this.startAt = undefined;
    return valid ? frame : undefined;
  }
  matches(frame: Frame) {
    return this.latest?.key === frame.key && this.latest.id === frame.id;
  }
  clear() {
    this.latest = undefined;
    this.startAt = undefined;
  }
}

// At most one native request in flight. Never wait for a frame at dispatch.
export class Vision {
  private child?: ChildProcess;
  private timer?: NodeJS.Timeout;
  private busy = false;
  private urgent = false;
  private speaking = false;
  private cache = new FrameCache();
  failed = false;
  start() {
    if (this.child || this.failed) return;
    const dev = import.meta.url.endsWith(".ts");
    const child = (this.child = fork(
      new URL(dev ? "./worker.ts" : "./worker.js", import.meta.url),
      [],
      {
        serialization: "advanced",
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        execArgv: dev ? ["--import", import.meta.resolve("tsx")] : [],
        cwd: process.env.SystemRoot || "/",
      },
    ));
    const fail = () => {
      if (child === this.child) {
        this.failed = true;
        this.stop();
      }
    };
    child.once("exit", fail).once("error", fail);
    child.on("message", (frame: Frame | null) => {
      if (this.child !== child) return;
      clearTimeout(this.timer);
      this.busy = false;
      this.cache.update(frame);
      const delay = this.urgent ? 0 : this.speaking ? 200 : 850;
      this.urgent = false;
      this.timer = setTimeout(() => this.sample(), delay);
    });
    this.sample();
  }
  private sample() {
    const child = this.child;
    if (!child) return;
    if (this.busy) {
      this.urgent = true;
      return;
    }
    clearTimeout(this.timer);
    this.busy = true;
    this.timer = setTimeout(() => {
      this.failed = true;
      this.stop();
    }, 3000);
    child.send("sample");
  }
  current(frame: Frame) {
    return this.cache.matches(frame);
  }
  commit(frame: Frame) {
    // Keep deltas relative to a single complete anchor, never another crop.
    if (frame.id && !frame.patch) this.child?.send(frame.id);
  }
  begin() {
    this.speaking = true;
    this.cache.begin();
    this.sample();
  }
  refresh() {
    this.sample();
  }
  take() {
    this.speaking = false;
    return this.cache.take();
  }
  stop() {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = undefined;
    child?.kill();
    this.cache.clear();
  }
}
