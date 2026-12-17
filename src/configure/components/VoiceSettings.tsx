import {
  forProvider,
  modelFields,
  supportsTranscription,
  saveTranscription,
  removeTranscription,
  resolveTranscription,
} from "../../core/transcription/config.js";
import {
  newTranscription,
  modelLabel,
  selectOption,
  optionChoices,
  builtins,
  presets,
  type ResolvedTranscription,
} from "../../core/transcription/settings.js";

import type { Config, ConfigData } from "../../core/config.js";
import type { MenuItem, PromptState } from "../types.js";
import { MenuScreen } from "./MenuScreen.js";

export type VoiceDraft = {
  model: ResolvedTranscription;
  original?: string;
};
type Props = {
  config: Config;
  voiceDraft: VoiceDraft | null;
  setVoiceDraft(value: VoiceDraft | null): void;
  setPrompt(value: PromptState | null): void;
  updateConfig(partial: Partial<ConfigData>, message: string): boolean;
  setError(message: string): void;
  onBack(): void;
};
export function VoiceSettings({
  config,
  voiceDraft,
  setVoiceDraft,
  setPrompt,
  updateConfig,
  setError,
  onBack,
}: Props) {
  const settings = config.voice ?? {};
  const models = config.transcriptions;
  const back = () => setVoiceDraft(null);
  const items: MenuItem[] = [];
  if (voiceDraft) {
    const { model, original } = voiceDraft;
    const field = (key: string, label: string, value: string) =>
      items.push({
        label: label + " • " + (value || "(unset)"),
        value: () =>
          setPrompt({
            title: model.name,
            label,
            initialValue: value,
            onSubmit: async (raw) => {
              const val = raw.trim();
              setVoiceDraft({
                original,
                model:
                  key === "name"
                    ? { ...model, name: val }
                    : { ...model, options: { ...model.options, [key]: val } },
              });
              setPrompt(null);
            },
          }),
      });
    field("name", "Transcription model name", model.name);
    for (const [key, label] of modelFields(model)) {
      const choices = optionChoices(model, key);
      if (!choices.length) field(key, label, model.options[key] ?? "");
      else
        for (const [value, title] of choices)
          items.push({
            label:
              (model.options[key] === value ? "● " : "○ ") +
              label +
              " • " +
              title,
            value: () =>
              setVoiceDraft({
                original,
                model: selectOption(model, key, value),
              }),
          });
    }
    items.push({
      label: "Save and use",
      value: () => {
        try {
          if (
            updateConfig(
              { transcriptions: saveTranscription(models, model, original) },
              "Transcription model saved.",
            )
          )
            back();
        } catch (e) {
          setError((e as Error).message);
        }
      },
    });
    if (original)
      items.push({
        label: "Remove transcription model",
        value: () => {
          if (
            updateConfig(
              { transcriptions: removeTranscription(models, original) },
              "Transcription model removed.",
            )
          )
            back();
        },
      });
    items.push({ label: "Discard changes", value: back });
  } else {
    for (const [key, label] of [
      [
        "readback",
        "Readback · Read short replies aloud (headphones recommended)",
      ],
      [
        "foreground",
        "Foreground · Share the active app and title with chat model",
      ],
      [
        "screenshot",
        "Screenshot · Continuously sample focused window • send screenshots to chat model and history",
      ],
    ] as const) {
      items.push({
        label: label + " • " + (settings[key] ? "Yes" : "No"),
        value: () =>
          void updateConfig(
            { voice: { ...config.voice, [key]: !settings[key] } },
            "Restart voice to apply this setting.",
          ),
      });
    }
    for (const model of models.map((m) =>
      resolveTranscription(m, config.providers),
    ))
      items.push({
        label:
          (config.defaultTranscription.name === model.name ? "● " : "○ ") +
          modelLabel(model),
        value: () => setVoiceDraft({ model, original: model.name }),
      });
    for (const saved of config.providers.filter(supportsTranscription)) {
      items.push({
        label: "Add model • " + saved.name,
        value: () => setVoiceDraft({ model: forProvider(saved) }),
      });
    }
    for (const k of builtins)
      items.push({
        label: "Add " + presets[k].label,
        value: () => setVoiceDraft({ model: newTranscription(k) }),
      });
    items.push({ label: "Back", value: onBack });
  }
  return (
    <MenuScreen
      title="Transcription"
      description="Select a model to edit or set as default. /voice starts listening in chat. Cloud models receive your speech."
      items={items}
    />
  );
}
