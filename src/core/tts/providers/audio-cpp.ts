import { AudioProcess } from "../../audio-cpp/process.js";
import type { Settings, Synthesize } from "../types.js";

export function audioCpp(settings: Settings): Synthesize {
  const { model, voice, voiceFile, device, threads, speed, language, family } =
    settings;
  let worker: AudioProcess | undefined;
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
    const worker = new AudioProcess(
      {
        type: "load",
        task: "tts",
        path,
        family,
        device: device ?? "best",
        threads: threads ?? 4,
      },
      status,
    );
    try {
      await worker.open(signal);
      signal.throwIfAborted();
      return worker;
    } catch (error) {
      worker.close();
      throw error;
    }
  }
  const synthesize: Synthesize = async function* (text, signal) {
    const session = worker;
    const sessionModel = session ?? (await open(signal, () => {}));
    try {
      let started = false;
      while (true) {
        try {
          for await (const chunk of sessionModel.current.run(
            {
              type: "speak",
              id: ++id,
              text,
              voice: voice || undefined,
              language,
              speed,
            },
            signal,
          )) {
            started = true;
            yield chunk;
          }
          return;
        } catch (error) {
          // Replaying after any PCM was delivered would repeat spoken words.
          if (started) throw error;
          await sessionModel.recover(error, signal);
        }
      }
    } finally {
      if (!session) sessionModel.close();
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
