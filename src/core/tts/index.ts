import type { Config } from "../config.js";
import { resolveTts, validateTts, type Tts } from "./settings.js";
import { NativePlayer, nativeWithReference } from "./playback/native.js";
import { CloudPlayer } from "./playback/cloud.js";
import type { Player, Reference, Synthesize } from "./types.js";

export function synthesizer(
  settings: Tts,
  providers: Config["providers"],
): Synthesize {
  validateTts(settings, providers);
  const t = resolveTts(settings);
  if (t.provider === "native") throw Error("Native speech plays directly");
  const saved = providers.find((p) => p.name === t.connection);
  async function connect(): Promise<Synthesize> {
    if (t.provider === "elevenlabs")
      return (await import("./providers/elevenlabs.js")).elevenlabs(t);
    if (saved?.provider === "openai")
      return (await import("./providers/openai.js")).openai(t, saved.options);
    if (saved?.provider === "google") {
      const create =
        t.provider === "google"
          ? (await import("./providers/google.js")).google
          : (await import("./providers/gemini.js")).gemini;
      return create(t, saved.options);
    }
    throw Error("Missing speech provider");
  }
  // Keep credentials and SDK clients scoped to one listening session.
  let ready: Promise<Synthesize> | undefined;
  return async function* (text, signal) {
    ready ??= connect().catch((e) => {
      ready = undefined;
      throw e;
    });
    const run = await ready;
    signal.throwIfAborted();
    yield* run(text, signal);
  };
}

export function createPlayer(
  settings: Tts | undefined,
  providers: Config["providers"],
  reference?: Reference,
): Player {
  if (!settings || settings.provider === "native")
    return reference
      ? nativeWithReference(settings ?? {}, reference)
      : new NativePlayer(settings);
  return new CloudPlayer(
    synthesizer(settings, providers),
    settings.streaming,
    undefined,
    reference,
  );
}
