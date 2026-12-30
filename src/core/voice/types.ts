import { TtsSchema, validateTts } from "../tts/settings.js";
import { DecisionSchema, decisionProvider } from "../decisions/settings.js";
import { z } from "zod";

const named = {
  name: z.string().trim().min(1),
  default: z.boolean().default(false),
};
const VoiceSchema = z.strictObject({
  decisions: z
    .array(z.strictObject({ ...named, settings: DecisionSchema }))
    .optional(),
  decisionsEnabled: z.boolean().optional(),
  speech: z
    .array(z.strictObject({ ...named, settings: TtsSchema }))
    .min(1)
    .optional(),
  tts: TtsSchema.optional(),
  decision: DecisionSchema.optional(),
  controls: z.boolean().optional(),
  readback: z.boolean().optional(),
  speechMode: z.enum(["final", "progress"]).optional(),
  foreground: z.boolean().optional(),
  screenshot: z.boolean().optional(),
});

// Accept old configs without interpreting or retaining phrase lists.
export const VoiceOptionsSchema = VoiceSchema.or(
  VoiceSchema.extend({
    shortcuts: z.record(z.string(), z.array(z.string())),
  }).transform(({ shortcuts: _, ...voice }) => voice),
)
  .superRefine((voice, ctx) => {
    for (const key of ["decisions", "speech"] as const) {
      const rows = voice[key] ?? [];
      if (new Set(rows.map((r) => r.name)).size !== rows.length)
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Choose unique model names.",
        });
      if (rows.filter((r) => r.default).length > 1)
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Choose one default model.",
        });
    }
  })
  .transform((voice) => {
    // Active settings are derived on read. Persist only one source of truth.
    if (voice.speech) delete voice.tts;
    if (voice.decisions) delete voice.decision;
    return voice;
  });
export type VoiceSettings = z.infer<typeof VoiceOptionsSchema>;

export function validateVoiceProviders(
  voice: VoiceSettings | undefined,
  providers: readonly { name: string; provider: string; options: object }[],
) {
  validateTts(voice?.tts, providers);
  if (voice?.decision) decisionProvider(voice.decision, providers);
  for (const row of voice?.decisions ?? [])
    decisionProvider(row.settings, providers);
  for (const row of voice?.speech ?? []) validateTts(row.settings, providers);
}
export function renameVoiceProvider(
  voice: VoiceSettings,
  from: string,
  to: string,
) {
  const next = VoiceOptionsSchema.parse(voice);
  if (next.decision?.provider === from) next.decision.provider = to;
  if (next.tts?.connection === from) next.tts.connection = to;
  for (const row of next.decisions ?? [])
    if (row.settings.provider === from) row.settings.provider = to;
  for (const row of next.speech ?? [])
    if (row.settings.connection === from) row.settings.connection = to;
  return next;
}
export function activeModel<T extends { default: boolean }>(
  rows: readonly T[],
) {
  return rows.find((row) => row.default) ?? rows[0];
}

export const playbackModes = [
  ["off", "Off"],
  ["final", "Final replies only"],
  ["progress", "Progress and final replies"],
] as const;
export type PlaybackMode = (typeof playbackModes)[number][0];
export function playbackMode(settings: VoiceSettings): PlaybackMode {
  return settings.readback === false ? "off" : (settings.speechMode ?? "final");
}
export function setPlaybackMode(
  settings: VoiceSettings,
  mode: PlaybackMode,
): VoiceSettings {
  return {
    ...settings,
    readback: mode !== "off",
    speechMode: mode === "off" ? settings.speechMode : mode,
  };
}

export function resolveVoiceSettings(settings: VoiceSettings = {}) {
  return {
    ...settings,
    ...(settings.speech && { tts: activeModel(settings.speech)?.settings }),
    ...(settings.decisions && {
      decision: !settings.decisionsEnabled
        ? undefined
        : activeModel(settings.decisions)?.settings,
    }),
    readback: settings.readback ?? true,
    foreground: settings.foreground ?? true,
    screenshot: settings.screenshot ?? true,
  };
}

export type VoiceEvent = {
  text: string;
  screen?: boolean;
} & (
  | { type: "status"; listening?: boolean; command?: never }
  | { type: "final"; command?: "cancel" | "off"; listening?: never }
  | {
      type: "partial" | "error" | "speech" | "empty" | "quiet";
      listening?: never;
      command?: never;
    }
);
