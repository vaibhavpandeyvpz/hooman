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
  .superRefine((v, ctx) => {
    const allowed = ttsFields(v).map((f) => f.key);
    for (const k of Object.keys(fields) as Field[]) {
      if (k === "model" && v.provider === "native" && v.model === "system")
        continue;
      if (v[k] !== undefined && !allowed.includes(k))
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: "Unsupported speech setting for this model.",
        });
    }
    const range = speedRange(v.provider);
    if (v.speed !== undefined && (v.speed < range[0] || v.speed > range[1]))
      ctx.addIssue({
        code: "custom",
        path: ["speed"],
        message: "Speed must be " + range.join(" to ") + ".",
      });
    if (v.provider === "elevenlabs" && v.voice && !/^[\w-]+$/.test(v.voice))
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
export function resolveTts(v: Tts = { provider: "native", streaming: true }) {
  return {
    ...defaults[v.provider],
    ...v,
    model: v.model ?? defaults[v.provider].model,
    voice: v.voice ?? defaults[v.provider].voice,
  };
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
export function matchesTts(v: Tts, c: Pick<Tts, "provider" | "connection">) {
  return v.provider === c.provider && v.connection === c.connection;
}
export function validateTts(
  v: Tts | undefined,
  providers: readonly Provider[],
) {
  if (v && !ttsChoices(providers).some((c) => matchesTts(v, c)))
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
export function ttsFields(v: Tts) {
  const t = resolveTts(v);
  const keys: Field[] =
    v.provider === "native" ? ["voice"] : ["model", "voice"];
  if (v.provider === "google") keys.push("language");
  if (v.provider !== "gemini") keys.push("speed");
  if (v.provider === "elevenlabs") {
    keys.push("stability", "similarityBoost", "style", "secret");
  } else if (
    v.provider === "gemini" ||
    (["openai", "litellm"].includes(v.provider) &&
      !/^tts-1(?:-hd)?(?:-\d+)?$/.test(t.model))
  )
    keys.push("instructions");
  return keys.map((key) => {
    let label = fields[key];
    if (key === "voice" && v.provider === "elevenlabs") label = "Voice ID";
    if (key === "model" && v.provider === "litellm")
      label = "Model or deployment alias";
    if (key === "speed") label += " (" + speedRange(v.provider).join("–") + ")";
    return {
      key,
      label,
      numeric: ["speed", "stability", "similarityBoost", "style"].includes(key),
      value: String(v[key] ?? (key === "speed" ? 1 : (t[key] ?? ""))),
    };
  });
}
export function editTts(
  v: Tts,
  field: ReturnType<typeof ttsFields>[number],
  raw: string,
) {
  const next = { ...v };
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
