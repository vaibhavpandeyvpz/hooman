import buildVad, { VADMode, VADEvent } from "@ozymandiasthegreat/vad";

export type AudioFrame = { samples: Int16Array; speech: boolean };
export type AudioInput = (
  signal: AbortSignal,
  ready: () => void,
) => AsyncIterable<AudioFrame>;

// Native capture buffers 20 ms mono frames while the recognizer commits a turn.
export async function* microphone(
  signal: AbortSignal,
  ready: () => void,
): AsyncGenerator<AudioFrame> {
  const [{ PvRecorder }, VAD] = await Promise.all([
    import("@picovoice/pvrecorder-node"),
    buildVad(),
  ]);
  if (signal.aborted) return;
  const mic = new PvRecorder(320, -1, 250);
  try {
    const vad = new VAD(VADMode.AGGRESSIVE, 16000);
    try {
      mic.start();
      ready();
      while (!signal.aborted) {
        const samples = await mic.read();
        if (!signal.aborted)
          yield {
            samples,
            speech: vad.processFrame(samples) === VADEvent.VOICE,
          };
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
