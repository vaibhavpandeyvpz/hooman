import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { TranscriptionSession, Emit } from "../types.js";
import { localModel } from "./catalog.js";
import { cudaDirectory } from "./device.js";
import { install, filename } from "./model-files.js";

type Stream = {
  acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void;
  inputFinished(): void;
};
interface Recognizer {
  createStream(): Stream;
  isReady(s: Stream): boolean;
  decode(s: Stream): void;
  getResult(s: Stream): { text: string };
}
export async function local(
  options: Record<string, string>,
  emit: Emit,
  signal: AbortSignal,
): Promise<TranscriptionSession & { device: string; reset(): void }> {
  const entry = localModel(options);
  const device = options.device === "cuda" ? "cuda" : "cpu";
  const dir = entry ? await install(entry, emit, signal) : options.modelDir!;
  const file = (k: string) => {
    const path = join(
      dir,
      k === "tokens" ? "tokens.txt" : entry ? filename(k, entry) : k + ".onnx",
    );
    if (!existsSync(path))
      throw Error("Missing local speech model file: " + path);
    return path;
  };
  emit(
    "status",
    "Loading " +
      (entry?.name ?? "custom model") +
      " · " +
      device.toUpperCase() +
      "…",
  );
  const { OnlineRecognizer } = createRequire(import.meta.url)(
    device === "cuda"
      ? join(cudaDirectory(), "streaming-asr.js")
      : "sherpa-onnx-node",
  );
  const r: Recognizer = new OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: file("encoder"),
        decoder: file("decoder"),
        joiner: file("joiner"),
      },
      tokens: file("tokens"),
      numThreads: Number(options.threads ?? 2),
      provider: device,
    },
  });
  if (device === "cuda") {
    // Pay the first kernel setup cost before opening the microphone.
    const warm = r.createStream();
    warm.acceptWaveform({
      samples: new Float32Array(16000),
      sampleRate: 16000,
    });
    warm.inputFinished();
    while (r.isReady(warm)) r.decode(warm);
    const report = process.report.getReport() as { sharedObjects?: string[] };
    if (
      !report.sharedObjects?.some((s) =>
        s.endsWith(
          process.platform === "linux"
            ? "libonnxruntime_providers_cuda.so"
            : "onnxruntime_providers_cuda.dll",
        ),
      )
    )
      throw Error(
        "CUDA provider did not load. Check the speech runtime or choose CPU.",
      );
  }
  function newStream() {
    const s = r.createStream();
    // The 20M encoder loses initial words on tightly cropped utterances.
    if (entry?.prefixSamples)
      s.acceptWaveform({
        sampleRate: 16000,
        samples: new Float32Array(entry.prefixSamples),
      });
    return s;
  }
  let stream = newStream(),
    last = "";
  function feed(samples: Float32Array, finish = false) {
    stream.acceptWaveform({ sampleRate: 16000, samples });
    if (finish) stream.inputFinished();
    while (r.isReady(stream)) r.decode(stream);
    const text = r.getResult(stream).text.trim();
    if (text !== last && !finish) emit("partial", text);
    last = text;
  }
  return {
    device,
    send(frame) {
      feed(Float32Array.from(frame, (x) => x / 32768));
    },
    async commit() {
      feed(new Float32Array(8000), true);
      const text = last;
      stream = newStream();
      last = "";
      return text;
    },
    reset() {
      stream = newStream();
      last = "";
    },
    stop() {},
  };
}
