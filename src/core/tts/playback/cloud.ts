import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";
import type { Player, Synthesize } from "../types.js";

export async function* audioFrames(
  source: AsyncIterable<Uint8Array>,
  streaming: boolean,
) {
  const buffered: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of source) {
    if (!chunk.length) continue;
    length += chunk.length;
    if (length > 48000 * 90) throw Error("Speech response too large");
    if (streaming) yield chunk;
    else buffered.push(chunk);
  }
  if (!length || length % 2) throw Error("Invalid speech audio");
  if (!streaming) yield Buffer.concat(buffered);
}

async function playPcm(frames: AsyncIterable<Uint8Array>, signal: AbortSignal) {
  const dev = import.meta.url.endsWith(".ts");
  const worker = fileURLToPath(
    new URL(dev ? "./pcm.ts" : "./pcm.js", import.meta.url),
  );
  const args = dev
    ? ["--import", import.meta.resolve("tsx"), worker]
    : [worker];
  const child = spawn(process.execPath, args, {
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
    signal,
  });
  try {
    const [, [code]] = await Promise.all([
      pipeline(frames, child.stdin, { signal }),
      once(child, "close"),
    ]);
    if (code !== 0) throw Error("Speaker unavailable");
  } finally {
    child.kill();
  }
}

export class CloudPlayer implements Player {
  private current?: AbortController;
  constructor(
    private synthesize: Synthesize,
    private streaming: boolean,
    private playAudio = playPcm,
  ) {}
  play(text: string, done: (ok: boolean) => void) {
    this.interrupt();
    const request = (this.current = new AbortController());
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(90000),
    ]);
    const finish = (ok: boolean) => {
      if (this.current !== request) return;
      this.current = undefined;
      request.abort();
      done(ok);
    };
    const frames = audioFrames(this.synthesize(text, signal), this.streaming);
    void this.playAudio(frames, signal).then(
      () => finish(true),
      () => finish(false),
    );
  }
  interrupt() {
    this.current?.abort();
    this.current = undefined;
  }
  stop() {
    this.interrupt();
  }
}
