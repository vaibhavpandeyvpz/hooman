import { create } from "@ai-ecoverse/wasm-webrtc-audio-processing/node";
import { createRequire } from "node:module";

// The Emscripten module has no declarations. Only these native exports are used.
interface NoiseModule {
  HEAPF32: Float32Array;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  _rnnoise_create(model: number): number;
  _rnnoise_destroy(state: number): void;
  _rnnoise_process_frame(state: number, output: number, input: number): number;
}
const loadNoise: () => Promise<NoiseModule> = createRequire(import.meta.url)(
  "@echogarden/rnnoise-wasm",
).default;
let modulePromise: Promise<NoiseModule> | undefined;

// 48 kHz intermediate rate for RNNoise and AEC3. A windowed sinc limits
// both paths to the recorder band before decimation to 16 kHz.
const taps = Float32Array.from({ length: 49 }, (_, i) => {
  const n = i - 24;
  return (
    (n ? Math.sin(0.3 * Math.PI * n) / (Math.PI * n) : 0.3) *
    (0.54 - 0.46 * Math.cos((Math.PI * i) / 24))
  );
});
class Lowpass {
  private history = new Float32Array(48 + 960);
  filter(input: Float32Array, step: number, output: Float32Array) {
    this.history.set(input, 48);
    for (let i = 0; i < output.length; i++) {
      let value = 0;
      for (let j = 0; j < taps.length; j++)
        value += taps[j]! * this.history[i * step + j]!;
      output[i] = value;
    }
    this.history.copyWithin(0, 960);
  }
}

// Keep a bounded FIFO for the speaker worker's small, device-paced writes.
// AEC3 estimates the remaining output-device and acoustic delay.
export class PlaybackReference {
  private data = Buffer.alloc(0);
  push(chunk: Uint8Array | null) {
    this.data = chunk
      ? Buffer.concat([this.data, chunk]).subarray(-14400)
      : Buffer.alloc(0);
  }
  read(target: Float32Array) {
    const bytes = Math.min(960, this.data.length & ~1);
    target.fill(0);
    for (let i = 0; i < bytes; i += 2)
      target[i] = (this.data.readInt16LE(i) * 2) / 32768;
    this.data = this.data.subarray(bytes);
  }
}

export class MicProcessor {
  static async open() {
    return new MicProcessor(await (modulePromise ??= loadNoise()));
  }
  readonly playback = new PlaybackReference();
  private aec = create({ sampleRate: 48000 });
  private capture = new Lowpass();
  private render = new Lowpass();
  private output = new Lowpass();
  private work = new Float32Array(960);
  private mic = new Float32Array(960);
  private ref = new Float32Array(960);
  private filtered = new Float32Array(320);
  private state: number;
  private pcm: number;
  private constructor(private noise: NoiseModule) {
    this.state = noise._rnnoise_create(0);
    this.pcm = noise._malloc(480 * 4);
    if (!this.state || !this.pcm) {
      this.close();
      throw Error("Unable to allocate noise suppression buffers.");
    }
  }
  process(samples: Int16Array) {
    this.work.fill(0);
    for (let i = 0; i < 320; i++) this.work[3 * i] = (samples[i]! * 3) / 32768;
    this.capture.filter(this.work, 1, this.mic);
    this.playback.read(this.work);
    this.render.filter(this.work, 1, this.ref);
    this.aec.cancel(this.mic, this.ref, this.mic);
    // AEC uses normalized floats. RNNoise expects signed 16-bit PCM levels.
    const start = this.pcm / 4;
    for (const offset of [0, 480]) {
      for (let i = 0; i < 480; i++)
        this.noise.HEAPF32[start + i] = this.mic[offset + i]! * 32768;
      this.noise._rnnoise_process_frame(this.state, this.pcm, this.pcm);
      this.mic.set(this.noise.HEAPF32.subarray(start, start + 480), offset);
    }
    this.output.filter(this.mic, 3, this.filtered);
    return Int16Array.from(this.filtered, (x) =>
      Math.max(-32768, Math.min(32767, Math.round(x))),
    );
  }
  close() {
    this.aec.destroy();
    this.noise._free(this.pcm);
    this.noise._rnnoise_destroy(this.state);
  }
}
