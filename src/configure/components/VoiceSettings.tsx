import {
  ttsChoices,
  ttsFields,
  matchesTts,
  editTts,
  TtsSchema,
  type Tts,
} from "../../core/tts/settings.js";
import {
  playbackModes,
  playbackMode,
  setPlaybackMode,
} from "../../core/voice/types.js";
import {
  supportsDecisions,
  decisionModel,
} from "../../core/decisions/settings.js";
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
import { Confirmation, MenuScreen } from "./MenuScreen.js";

export type VoiceDraft = {
  model: ResolvedTranscription;
  original?: string;
  choosing?: string;
  removing?: boolean;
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
  const settings = config.voice;
  const models = config.transcriptions;
  const back = () => setVoiceDraft(null);
  const items: MenuItem[] = [];
  if (voiceDraft) {
    const { model, original } = voiceDraft;

    const returnToEditor = () => setVoiceDraft({ model, original });
    if (voiceDraft.removing && original)
      return (
        <Confirmation
          title="Remove transcription model?"
          description={
            models.length === 1
              ? "Removing this model restores the default local model."
              : original
          }
          cancelLabel="Keep model"
          onCancel={returnToEditor}
          confirmLabel={"Remove " + original}
          onConfirm={() => {
            if (
              updateConfig(
                { transcriptions: removeTranscription(models, original) },
                "Transcription model removed.",
              )
            )
              back();
          }}
        />
      );
    if (voiceDraft.choosing) {
      const key = voiceDraft.choosing;
      const choices = optionChoices(model, key);
      return (
        <MenuScreen
          key={key}
          title={modelFields(model).find(([field]) => field === key)?.[1]}
          description={model.name}
          initialIndex={Math.max(
            0,
            choices.findIndex(([value]) => value === model.options[key]),
          )}
          items={choices.map(([value, title]) => ({
            key: value,
            label: title + (value === model.options[key] ? " • Current" : ""),
            value: () =>
              setVoiceDraft({
                original,
                model: selectOption(model, key, value),
              }),
          }))}
        />
      );
    }
    const field = (key: string, label: string, value: string) =>
      items.push({
        label:
          label +
          " • " +
          (value ? (key === "apiKey" ? "[REDACTED]" : value) : "(unset)"),
        value: () =>
          setPrompt({
            title: model.name,
            label,
            credential: key === "apiKey",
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
        items.push({
          key,
          label:
            label +
            " • " +
            (choices.find(([value]) => value === model.options[key])?.[1] ??
              "Choose…"),
          value: () => setVoiceDraft({ ...voiceDraft, choosing: key }),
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
        value: () => setVoiceDraft({ ...voiceDraft, removing: true }),
      });
    items.push({ label: "Discard changes", value: back });
  } else {
    for (const [mode, label] of playbackModes)
      items.push({
        key: "speech:" + mode,
        section: "Spoken replies",
        label,
        checked: playbackMode(settings) === mode,
        value: () =>
          void updateConfig(
            { voice: setPlaybackMode(settings, mode) },
            "Saved. Restart voice to apply.",
          ),
      });

    const tts = settings.tts ?? TtsSchema.parse({});
    const saveTts = (next: Tts) =>
      updateConfig(
        { voice: { ...settings, tts: next } },
        "Speech saved. Restart voice to apply.",
      );
    const speechSection = "Text to speech";
    for (const { label, provider, connection } of ttsChoices(
      config.providers,
    )) {
      const current = matchesTts(tts, { provider, connection });
      items.push({
        key: "tts:" + provider + ":" + connection,
        label,
        section: speechSection,
        checked: current,
        summary:
          provider === "native"
            ? "Local playback"
            : "Sends spoken text to this provider",
        value: () => {
          if (!current)
            saveTts({ provider, connection, streaming: tts.streaming });
        },
      });
    }
    items.push({
      key: "streaming",
      section: speechSection,
      label: "Stream speech audio",
      checked: tts.streaming,
      value: () => {
        saveTts({ ...tts, streaming: !tts.streaming });
      },
    });
    for (const field of ttsFields(tts)) {
      items.push({
        key: "tts-field:" + field.key,
        section: speechSection,
        label: field.label + " · " + (field.value || "Default"),
        value: () =>
          setPrompt({
            title: "Text to speech · " + tts.provider,
            label: field.label,
            initialValue: field.value,
            onSubmit: async (raw) => {
              try {
                if (saveTts(editTts(tts, field, raw))) setPrompt(null);
              } catch {
                setError(
                  "Check " + field.label + ". Clear to restore the default.",
                );
              }
            },
          }),
      });
    }
    for (const [key, label] of [
      ["foreground", "Share foreground window details"],
      ["controls", "Share control labels for named clicks"],
      ["screenshot", "Share screenshots"],
    ] as const) {
      items.push({
        key,
        section: "Voice controls",
        label,
        checked: !!settings[key],
        value: () =>
          void updateConfig(
            { voice: { ...config.voice, [key]: !settings[key] } },
            "Saved. Restart voice to apply.",
          ),
      });
    }
    const selected = settings.decision;
    const section = "Voice decisions";
    items.push({
      section,
      label: "Off · send requests to chat",
      checked: !selected,
      value: () => {
        updateConfig(
          { voice: { ...settings, decision: undefined } },
          "Decision routing off. Restart voice to apply.",
        );
      },
    });
    for (const provider of config.providers.filter(supportsDecisions)) {
      const active = selected?.provider === provider.name;
      const initialValue = active ? selected.model : decisionModel(provider);
      items.push({
        section,
        key: "decision:" + provider.name,
        checked: active,
        label: provider.name + (active ? " · " + initialValue : ""),
        summary: "Send confirmed transcripts to this provider",
        value: () =>
          setPrompt({
            title: provider.name,
            label: "Decision model or LiteLLM alias",
            initialValue,
            onSubmit: async (raw) => {
              if (
                updateConfig(
                  {
                    voice: {
                      ...settings,
                      decision: { provider: provider.name, model: raw.trim() },
                    },
                  },
                  "Decision model saved. Restart voice to apply.",
                )
              )
                setPrompt(null);
            },
          }),
      });
    }
    for (const model of models.map((m) =>
      resolveTranscription(m, config.providers),
    ))
      items.push({
        section: "Transcription",
        label:
          modelLabel(model) +
          (config.defaultTranscription.name === model.name ? " • Default" : ""),
        value: () => setVoiceDraft({ model, original: model.name }),
      });
    for (const saved of config.providers.filter(supportsTranscription)) {
      items.push({
        section: "Add a model",
        label: saved.name,
        summary: "Use saved provider",
        value: () => setVoiceDraft({ model: forProvider(saved) }),
      });
    }
    for (const k of builtins)
      items.push({
        section: "Add a model",
        label: presets[k].label,
        summary: "Set up model",
        value: () => setVoiceDraft({ model: newTranscription(k) }),
      });
    items.push({ label: "Back", value: onBack });
  }
  return (
    <MenuScreen
      key={voiceDraft ? "editor" : "voice"}
      title={
        voiceDraft
          ? voiceDraft.original
            ? "Edit transcription model"
            : "Add transcription model"
          : "Voice"
      }
      description={
        voiceDraft
          ? "Save and use sets this model as the default."
          : "Toggles save immediately. Cloud providers receive speech."
      }
      footerHint={(item) => {
        if (item?.key?.startsWith("decision:"))
          return "Sends confirmed transcripts to this provider. Enter to choose the decision model.";
        if (item?.key?.startsWith("speech:"))
          return "Use the selected speech provider. Speak to interrupt. Headphones help reduce echo.";
        switch (item?.key) {
          case "streaming":
            return "Play cloud audio as it arrives when supported. Native speech plays directly.";
          case "foreground":
            return "The active app and window title can reach the model and chat history.";
          case "controls":
            return "Send up to 32 foreground control labels to the decision provider. Requires foreground sharing.";
          case "screenshot":
            return "Samples the focused window continuously. A screenshot can enter chat history per request.";
          default:
            return "↑↓ Move · Enter Select · Esc Back";
        }
      }}
      items={items}
    />
  );
}
