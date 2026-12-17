import { TtsSchema } from "../tts/settings.js";
import { DecisionSchema } from "../decisions/settings.js";
import { z } from "zod";

const VoiceSchema = z.strictObject({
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
);
export type VoiceSettings = z.infer<typeof VoiceOptionsSchema>;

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
