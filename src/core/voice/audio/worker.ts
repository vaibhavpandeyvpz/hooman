import { subscribeModelDownloadProgress } from "../../utils/download-progress.js";
import type { MicProcessor } from "./processing.js";
import { VoiceSession } from "../session.js";
import type { ResolvedTranscription } from "../../transcription/settings.js";
import { microphone } from "./input.js";

subscribeModelDownloadProgress((progress) => {
  if (process.connected) process.send?.({ type: "download", progress });
});
let processor: MicProcessor | undefined;
let session: VoiceSession | undefined;
function stop() {
  session?.stop();
  if (process.connected) process.disconnect?.();
}
process.on("disconnect", () => {
  session?.stop();
  setTimeout(() => process.exit(), 100);
});
process.on(
  "message",
  async (
    message:
      | ResolvedTranscription
      | { reference: Uint8Array | null }
      | "stop"
      | "park",
  ) => {
    if (message === "stop") return stop();
    if (message === "park") return session?.pause();
    if ("reference" in message)
      return processor?.playback.push(message.reference);
    session ??= new VoiceSession(message, (event) => {
      if (event.listening && session?.reusable && process.connected)
        process.send?.({ type: "reusable" });
      if (process.connected) process.send?.(event);
      if (event.type === "error") setImmediate(stop);
    });
    await session.run((signal, ready) =>
      microphone(signal, ready, (p) => {
        processor = p;
      }),
    );
    if (!session.stopped && process.connected)
      process.send?.({ type: "parked" });
  },
);
