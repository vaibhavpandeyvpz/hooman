import type { Config } from "../config.js";
import { defaultTts, resolveTts, validateTts, type Tts } from "./settings.js";
import { NativePlayer, nativeWithReference } from "./playback/native.js";
import { PcmPlayer } from "./playback/player.js";
import { audioCpp } from "./providers/audio-cpp.js";
import type { Player, Reference, Settings, Synthesize } from "./types.js";

type Connection = Config["providers"][number];
export interface SpeechProvider {
  create(
    settings: Settings,
    connection?: Connection,
    reference?: Reference,
  ): Player;
  synthesize?(settings: Settings, connection?: Connection): Synthesize;
}

function pcm(
  synthesize: NonNullable<SpeechProvider["synthesize"]>,
): SpeechProvider {
  return {
    synthesize,
    create: (settings, connection, reference) =>
      new PcmPlayer(
        synthesize(settings, connection),
        settings.streaming,
        undefined,
        reference,
      ),
  };
}

// Keep SDK imports, credentials and clients lazy and scoped to one listening session.
function hosted(
  connect: (settings: Settings, connection?: Connection) => Promise<Synthesize>,
) {
  return pcm((settings, connection) => {
    let ready: Promise<Synthesize> | undefined;
    return async function* (text, signal) {
      ready ??= connect(settings, connection).catch((error) => {
        ready = undefined;
        throw error;
      });
      const run = await ready;
      signal.throwIfAborted();
      yield* run(text, signal);
    };
  });
}
const openai = hosted(async (t, saved) => {
  if (saved?.provider !== "openai")
    throw Error("Missing OpenAI speech provider");
  return (await import("./providers/openai.js")).openai(t, saved.options);
});
export const speechProviders: Record<Tts["provider"], SpeechProvider> = {
  "audio-cpp": pcm(audioCpp),
  native: {
    create: (t, _, reference) =>
      reference ? nativeWithReference(t, reference) : new NativePlayer(t),
  },
  openai,
  elevenlabs: hosted(async (t, saved) =>
    (await import("./providers/elevenlabs.js")).elevenlabs(
      t,
      saved?.provider === "elevenlabs" ? saved.options.apiKey : undefined,
    ),
  ),
  google: hosted(async (t, saved) => {
    if (saved?.provider !== "google")
      throw Error("Missing Google speech provider");
    return (await import("./providers/google.js")).google(t, saved.options);
  }),
  gemini: hosted(async (t, saved) => {
    if (saved?.provider !== "google")
      throw Error("Missing Gemini speech provider");
    return (await import("./providers/gemini.js")).gemini(t, saved.options);
  }),
};

function resolve(settings: Tts, providers: Config["providers"]) {
  validateTts(settings, providers);
  return {
    provider: speechProviders[settings.provider],
    speech: resolveTts(settings),
    connection: providers.find((p) => p.name === settings.connection),
  };
}
export function synthesizer(
  settings: Tts,
  providers: Config["providers"],
): Synthesize {
  const { provider, speech, connection } = resolve(settings, providers);
  if (!provider.synthesize) throw Error("Native speech plays directly");
  return provider.synthesize(speech, connection);
}
export function createPlayer(
  settings: Tts | undefined,
  providers: Config["providers"],
  reference?: Reference,
): Player {
  const { provider, speech, connection } = resolve(
    settings ?? defaultTts(),
    providers,
  );
  return provider.create(speech, connection, reference);
}
