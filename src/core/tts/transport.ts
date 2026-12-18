import type { Tts } from "./settings.js";
import type { Synthesize } from "./types.js";

// A failed HTTP request may be billable. Only negotiate on an explicit
// endpoint rejection, never on auth, throttling, timeout or partial audio.
function unsupported(error: unknown) {
  if (!(error instanceof Error) || !("status" in error)) return false;
  if (error.status === 404 || error.status === 405) return true;
  return (
    (error.status === 400 || error.status === 422) &&
    /not supported in the (?:stream)?generateContent|unsupported (?:endpoint|route)|invalid url|does not support (?:this endpoint|audio\/speech)|use (?:the )?realtime/i.test(
      error.message,
    )
  );
}

export function selectTransport(
  transport: Tts["transport"],
  speech: Synthesize,
  realtime: Synthesize,
): Synthesize {
  if (transport === "speech") return speech;
  if (transport === "realtime") return realtime;
  let selected: Synthesize | undefined;
  return async function* (text, signal) {
    if (selected) return yield* selected(text, signal);
    try {
      for await (const chunk of speech(text, signal)) {
        selected = speech;
        yield chunk;
      }
    } catch (error) {
      signal.throwIfAborted();
      if (selected || !unsupported(error)) throw error;
      for await (const chunk of realtime(text, signal)) {
        selected = realtime;
        yield chunk;
      }
    }
  };
}
