import { z } from "zod";
import { supportsOpenAiVoice } from "../voice/provider.js";

const nonempty = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\x00-\x1f]+$/);
export const TtsSchema = z
  .strictObject({
    provider: z
      .enum(["native", "openai", "litellm", "google", "gemini", "elevenlabs"])
      .default("native"),
    connection: nonempty.optional(),
    streaming: z.boolean().default(true),
    model: nonempty.optional(),
    voice: nonempty.optional(),
    speed: z.number().min(0.25).max(4).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,3}-[A-Z]{2}$/)
      .optional(),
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
          message: "Unsupported speech setting for this model.",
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
export const defaults = {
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
export function resolveTts(
  settings: Tts = { provider: "native", streaming: true },
) {
  return {
    ...defaults[settings.provider],
    ...settings,
    model: settings.model ?? defaults[settings.provider].model,
    voice: settings.voice ?? defaults[settings.provider].voice,
  };
}
export function supportsStreaming(speech: Tts) {
  return (
    speech.provider !== "native" &&
    (speech.provider !== "google" || resolveTts(speech).model === "Chirp3-HD")
  );
}
export function ttsChoices(providers: readonly Provider[]) {
  const choices: {
    label: string;
    provider: Tts["provider"];
    connection?: string;
  }[] = [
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
  if (settings.provider === "google") keys.push("language");
  if (settings.provider !== "gemini") keys.push("speed");
  if (settings.provider === "elevenlabs") {
    keys.push("stability", "similarityBoost", "style", "secret");
  } else if (
    settings.provider === "gemini" ||
    (["openai", "litellm"].includes(settings.provider) &&
      !/^tts-1(?:-hd)?(?:-\d+)?$/.test(speech.model))
  )
    keys.push("instructions");
  return keys.map((key) => {
    let label = fields[key];
    if (key === "voice" && settings.provider === "elevenlabs")
      label = "Voice ID";
    if (key === "model" && settings.provider === "litellm")
      label = "Model or deployment alias";
    if (key === "speed")
      label += " (" + speedRange(settings.provider).join("–") + ")";
    const range =
      key === "speed"
        ? speedRange(settings.provider)
        : ["stability", "similarityBoost", "style"].includes(key)
          ? [0, 1]
          : undefined;
    return {
      key,
      label,
      numeric: !!range,
      min: range?.[0],
      max: range?.[1],
      value: String(
        settings[key] ?? (key === "speed" ? 1 : (speech[key] ?? "")),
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
  if (!value) delete next[field.key];
  else
    Object.assign(next, { [field.key]: field.numeric ? Number(value) : value });
  if (
    field.key === "model" &&
    !ttsFields(next).some((f) => f.key === "instructions")
  )
    delete next.instructions;
  return TtsSchema.parse(next);
}
