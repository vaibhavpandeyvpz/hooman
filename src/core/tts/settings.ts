import {
  devices,
  deviceChoices,
  starterOutput,
  parseAudioModel,
  voiceFilePath,
} from "../audio-cpp/settings.js";
import { z } from "zod";
import { supportsOpenAiVoice } from "../voice/provider.js";

const nonempty = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\x00-\x1f]+$/);
export const speechTransports = [
  {
    value: "auto",
    label: "Auto",
    detail:
      "Try Realtime only if the Speech API rejects the route before sending audio.",
  },
  {
    value: "speech",
    label: "Speech API",
    detail: "Use HTTP only. Enter a model that supports speech synthesis.",
  },
  {
    value: "realtime",
    label: "Realtime",
    detail:
      "Use a live model over WebSocket. This clears numeric speed. Set pace in instructions.",
  },
] as const;
export function supportsTransport(settings: { provider: string }) {
  return ["gemini", "openai", "litellm"].includes(settings.provider);
}
export const TtsSchema = z
  .strictObject({
    provider: z
      .enum([
        "audio-cpp",
        "native",
        "openai",
        "litellm",
        "google",
        "gemini",
        "elevenlabs",
      ])
      .default("audio-cpp"),
    device: z.enum(devices).optional(),
    family: nonempty.optional(),
    voiceFile: nonempty.optional(),
    threads: z.number().int().min(1).max(64).optional(),
    connection: nonempty.optional(),
    transport: z.enum(["auto", "speech", "realtime"]).optional(),
    streaming: z.boolean().default(true),
    model: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .regex(/^[^\x00-\x1f]+$/)
      .optional(),
    voice: nonempty.optional(),
    speed: z.number().min(0.25).max(4).optional(),
    language: nonempty.optional(),
    instructions: z.string().trim().min(1).max(1000).optional(),
    stability: z.number().min(0).max(1).optional(),
    similarityBoost: z.number().min(0).max(1).optional(),
    style: z.number().min(0).max(1).optional(),
    secret: z
      .string()
      .regex(/^[^:\s]+:[^:\s]+$/)
      .optional(),
  })
  .superRefine((settings, ctx) => {
    if (settings.transport && !supportsTransport(settings))
      ctx.addIssue({
        code: "custom",
        path: ["transport"],
        message: "Choose Gemini, OpenAI or LiteLLM to select a transport.",
      });
    if (
      settings.provider === "google" &&
      settings.language &&
      !/^[a-z]{2,3}-[A-Z]{2}$/.test(settings.language)
    )
      ctx.addIssue({
        code: "custom",
        path: ["language"],
        message: "Enter a language code such as en-US.",
      });
    if (settings.provider === "audio-cpp") {
      const speech = resolveTts(settings);
      try {
        parseAudioModel(speech.model);
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          path: ["model"],
          message: (error as Error).message,
        });
      }
      if (speech.voiceFile)
        try {
          voiceFilePath(speech.voiceFile, speech.voice);
        } catch (error) {
          ctx.addIssue({
            code: "custom",
            path: ["voiceFile"],
            message: (error as Error).message,
          });
        }
    }
    const allowed = ttsFields(settings).map((f) => f.key);
    for (const k of Object.keys(fields) as Field[]) {
      if (
        k === "model" &&
        settings.provider === "native" &&
        settings.model === "system"
      )
        continue;
      if (settings[k] !== undefined && !allowed.includes(k))
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: "Unsupported setting for this speech provider or transport.",
        });
    }
    const range = speedRange(settings.provider);
    if (
      settings.speed !== undefined &&
      (settings.speed < range[0] || settings.speed > range[1])
    )
      ctx.addIssue({
        code: "custom",
        path: ["speed"],
        message: "Speed must be " + range.join(" to ") + ".",
      });
    if (
      settings.provider === "elevenlabs" &&
      settings.voice &&
      !/^[\w-]+$/.test(settings.voice)
    )
      ctx.addIssue({
        code: "custom",
        path: ["voice"],
        message: "Enter a voice ID.",
      });
  });
export type Tts = z.infer<typeof TtsSchema>;
type Provider = { name: string; provider: string; options: object };
export function defaultTts(): Tts {
  return { provider: "audio-cpp", streaming: true, ...defaults["audio-cpp"] };
}
export const defaults = {
  "audio-cpp": {
    model: starterOutput.id,
    voice: starterOutput.voice,
    voiceFile: starterOutput.voiceFile,
    device: "best" as const,
    threads: 4,
  },
  native: { model: "system", voice: "" },
  google: { model: "Chirp3-HD", voice: "Kore", language: "en-US" },
  gemini: { model: "gemini-3.8-flash-tts", voice: "Kore" },
  openai: { model: "gpt-4o-mini-tts", voice: "alloy" },
  litellm: { model: "gpt-4o-mini-tts", voice: "alloy" },
  elevenlabs: {
    model: "eleven_flash_v2_5",
    voice: "JBFqnCBsd6RMkjVDRZzb",
    secret: "elevenlabs:api-key",
  },
};
export function speechTransport(settings: Tts) {
  return (
    speechTransports.find((t) => t.value === settings.transport) ??
    speechTransports[0]
  );
}

export function changeSpeechProvider(
  current: Tts,
  choice: Pick<Tts, "provider" | "connection">,
): Tts {
  const { provider, connection } = choice;
  const next: Tts = { provider, connection, streaming: current.streaming };
  if (supportsTransport(next)) next.transport = speechTransport(next).value;
  return next;
}

export function setSpeechTransport(
  settings: Tts,
  transport: NonNullable<Tts["transport"]>,
) {
  const next = { ...settings, transport };
  if (transport === "realtime") delete next.speed;
  return TtsSchema.parse(next);
}
export function resolveTts(settings: Tts = defaultTts()) {
  const model = settings.model ?? defaults[settings.provider].model;
  // Custom checkpoints get no starter voice or companion files.
  const custom =
    settings.provider === "audio-cpp" && model !== starterOutput.id;
  const voice =
    custom ||
    (["openai", "litellm"].includes(settings.provider) &&
      settings.transport !== "speech")
      ? ""
      : defaults[settings.provider].voice;
  return {
    ...defaults[settings.provider],
    ...settings,
    transport: supportsTransport(settings)
      ? speechTransport(settings).value
      : undefined,
    model,
    voice: settings.voice ?? voice,
    voiceFile:
      settings.voiceFile ??
      (settings.provider === "audio-cpp" && !custom
        ? starterOutput.voiceFile
        : undefined),
  };
}
export function supportsStreaming(speech: Tts) {
  return speech.provider !== "native";
}
export function ttsChoices(providers: readonly Provider[]) {
  const choices: {
    label: string;
    provider: Tts["provider"];
    connection?: string;
  }[] = [
    { label: "audio.cpp · On device", provider: "audio-cpp" },
    { label: "Native · system voice", provider: "native" },
    { label: "ElevenLabs", provider: "elevenlabs" },
  ];
  for (const p of providers) {
    const add = (provider: Tts["provider"], label: string) =>
      choices.push({
        provider,
        label: label + " · " + p.name,
        connection: p.name,
      });
    if (p.provider === "google") {
      if ("auth" in p.options && p.options.auth === "adc")
        add("google", "Google Cloud TTS");
      add("gemini", "Gemini");
    } else if (p.provider === "openai" && supportsOpenAiVoice(p)) {
      if ("baseURL" in p.options && p.options.baseURL)
        add("litellm", "LiteLLM");
      else add("openai", "OpenAI");
    }
  }
  return choices;
}
export function matchesTts(
  settings: Tts,
  choice: Pick<Tts, "provider" | "connection">,
) {
  return (
    settings.provider === choice.provider &&
    settings.connection === choice.connection
  );
}
export function validateTts(
  settings: Tts | undefined,
  providers: readonly Provider[],
) {
  if (
    settings &&
    !ttsChoices(providers).some((choice) => matchesTts(settings, choice))
  )
    throw Error(
      "Choose a matching saved speech provider. LiteLLM requires HTTPS or loopback HTTP.",
    );
}
const fields = {
  family: "Model family (optional)",
  voiceFile: "Voice file (optional)",
  device: "Device",
  threads: "CPU threads (1–64)",
  model: "Model",
  voice: "Voice",
  speed: "Speed",
  language: "Language code",
  instructions: "Speaking instructions",
  stability: "Stability (0–1)",
  similarityBoost: "Similarity boost (0–1)",
  style: "Style (0–1)",
  secret: "Hooman secret (service:name)",
};
type Field = keyof typeof fields;
function speedRange(provider: Tts["provider"]) {
  switch (provider) {
    case "elevenlabs":
      return [0.7, 1.2] as const;
    case "native":
    case "google":
      return [0.5, 2] as const;
    default:
      return [0.25, 4] as const;
  }
}
export function ttsFields(settings: Tts) {
  const speech = resolveTts(settings);
  const keys: Field[] =
    settings.provider === "native" ? ["voice"] : ["model", "voice"];
  const audio = settings.provider === "audio-cpp";
  if (audio) keys.push("voiceFile", "language", "family", "device", "threads");
  if (settings.provider === "google") keys.push("language");
  if (settings.provider !== "gemini" && settings.transport !== "realtime")
    keys.push("speed");
  if (settings.provider === "elevenlabs") {
    keys.push("stability", "similarityBoost", "style", "secret");
  } else if (supportsTransport(settings)) keys.push("instructions");
  return keys.map((key) => {
    let label = fields[key];
    if (key === "voice" && settings.provider === "elevenlabs")
      label = "Voice ID";
    if (key === "model" && settings.provider === "litellm")
      label = "Model or deployment alias";
    if (key === "speed" && speech.transport === "auto")
      label = "Speed · Speech API";
    if (key === "speed")
      label += " (" + speedRange(settings.provider).join("–") + ")";
    const choices = audio && key === "device" ? deviceChoices : undefined;
    const range =
      key === "threads"
        ? [1, 64]
        : key === "speed"
          ? speedRange(settings.provider)
          : ["stability", "similarityBoost", "style"].includes(key)
            ? [0, 1]
            : undefined;
    return {
      key,
      label,
      choices,
      numeric: !!range,
      min: range?.[0],
      max: range?.[1],
      value: String(
        settings[key] ?? (key === "speed" && !audio ? 1 : (speech[key] ?? "")),
      ),
    };
  });
}
export function editTts(
  settings: Tts,
  field: ReturnType<typeof ttsFields>[number],
  raw: string,
) {
  const next = { ...settings };
  const value = raw.trim();
  if (
    settings.provider === "audio-cpp" &&
    field.key === "model" &&
    value !== resolveTts(settings).model
  ) {
    delete next.voice;
    delete next.voiceFile;
    delete next.family;
    delete next.language;
    delete next.speed;
  }
  if (!value) delete next[field.key];
  else
    Object.assign(next, { [field.key]: field.numeric ? Number(value) : value });

  return TtsSchema.parse(next);
}
