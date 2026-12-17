import { VoiceSession } from "../session.js";
import type { ResolvedTranscription } from "../../transcription/settings.js";
import { microphone } from "./input.js";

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
  async (message: ResolvedTranscription | "stop" | "park") => {
    if (message === "stop") return stop();
    if (message === "park") return session?.pause();
    session ??= new VoiceSession(message, (event) => {
      if (event.listening && session?.reusable && process.connected)
        process.send?.({ type: "reusable" });
      if (process.connected) process.send?.(event);
      if (event.type === "error") setImmediate(stop);
    });
    await session.run(microphone);
    if (!session.stopped && process.connected)
      process.send?.({ type: "parked" });
  },
);
