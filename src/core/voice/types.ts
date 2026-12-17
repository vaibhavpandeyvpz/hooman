import { z } from "zod";

export const VoiceOptionsSchema = z.strictObject({
  shortcuts: z
    .partialRecord(
      z.enum(["cancel", "off", "scrollUp", "scrollDown", "window", "changes"]),
      z.array(z.string().trim().min(1)),
    )
    .optional(),
  readback: z.boolean().optional(),
  foreground: z.boolean().optional(),
  screenshot: z.boolean().optional(),
});

export type VoiceSettings = z.infer<typeof VoiceOptionsSchema>;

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
