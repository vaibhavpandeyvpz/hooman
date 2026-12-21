import { setImmediate as yieldToIO } from "node:timers/promises";
import { MicProcessor } from "./processing.js";
import buildVad, { VADMode, VADEvent } from "@ozymandiasthegreat/vad";

export type AudioFrame = { samples: Int16Array; speech: boolean };
export type AudioInput = (
  signal: AbortSignal,
  ready: () => void,
) => AsyncIterable<AudioFrame>;

// VAD can stay positive for several frames after a click. Require sustained
// energy above the room level as well. Only gate the speech flag, so the
// endpoint still has the original samples for the start of a word.
export class SpeechDetector {
  private floor?: number;
  private evidence = 0;

  frame(samples: Int16Array, voice: boolean) {
    let sum = 0,
      squares = 0;
    for (const sample of samples) {
      sum += sample;
      squares += sample * sample;
    }
    const mean = sum / samples.length;
    const rms = Math.sqrt(Math.max(0, squares / samples.length - mean * mean));
    if (!voice) {
      // Follow falling levels faster than rising ones. Limit the effect of
      // isolated loud frames on the noise estimate.
      this.floor ??= Math.min(rms, 120);
      const delta = Math.min(rms - this.floor, Math.max(40, this.floor));
      this.floor += delta * (delta < 0 ? 0.12 : 0.04);
    }
    const strong = voice && rms >= Math.max(40, (this.floor ?? 0) * 1.8);
    this.evidence = strong
      ? Math.min(6, this.evidence + 1)
      : Math.max(0, this.evidence - 2);
    // Five 20 ms frames plus two further onset frames in Endpoint.
    return this.evidence >= 5;
  }
}

// Check the original signal too. A denoiser can turn broadband clicks and
// hum into a tone that fools VAD. Speech usually has several adjacent
// samples moving together, even if some consonants do not.
export function coherentFrame(raw: Int16Array) {
  let energy = 0,
    adjacent = 0;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1]!,
      b = raw[i]!;
    adjacent += a * b;
    energy += a * a + b * b;
  }
  return 2 * adjacent > 0.55 * energy;
}

// Native capture buffers 20 ms mono frames while the recognizer commits a turn.
export async function* microphone(
  signal: AbortSignal,
  ready: () => void,
  attach?: (processor?: MicProcessor) => void,
): AsyncGenerator<AudioFrame> {
  const [{ PvRecorder }, VAD] = await Promise.all([
    import("@picovoice/pvrecorder-node"),
    buildVad(),
  ]);
  if (signal.aborted) return;
  const mic = new PvRecorder(320, -1, 250);
  try {
    const detector = new SpeechDetector();
    const vad = new VAD(VADMode.AGGRESSIVE, 16000);
    try {
      const processor = await MicProcessor.open();
      try {
        attach?.(processor);
        if (signal.aborted) return;
        mic.start();
        ready();
        while (!signal.aborted) {
          const raw = await mic.read();
          // Buffered reads may resolve synchronously after an STT commit.
          // Let speaker IPC and cancellation through before processing them.
          await yieldToIO();
          const samples = processor.process(raw);
          if (!signal.aborted)
            yield {
              samples,
              speech: detector.frame(
                samples,
                vad.processFrame(samples) === VADEvent.VOICE &&
                  coherentFrame(raw),
              ),
            };
        }
      } finally {
        attach?.();
        processor.close();
      }
    } finally {
      vad.destroy();
    }
  } finally {
    try {
      if (mic.isRecording) mic.stop();
    } finally {
      mic.release();
    }
  }
}
