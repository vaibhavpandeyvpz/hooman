import { modelHint, starterInput } from "../../core/audio-cpp/settings.js";
import {
  supportsStreaming,
  supportsTransport,
  speechTransports,
  speechTransport,
  changeSpeechProvider,
  setSpeechTransport,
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
  selectOption,
  optionChoices,
  builtins,
  presets,
  type ResolvedTranscription,
} from "../../core/transcription/settings.js";

import {
  voiceSections,
  voiceSummary,
  speechHint,
  speechFieldHint,
  streamingHint,
  transcriptionTransportHint,
  sharingOptions,
  decisionHint,
  connectionHint,
  transcriptionLabel,
  type VoiceSection,
} from "../../core/voice/presentation.js";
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
  page?: VoiceSection;
  speechField?: string;
  openPage(page?: VoiceSection, speechField?: string): void;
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
  page,
  openPage,
  speechField,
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
  const descriptions: Record<VoiceSection, string> = {
    decisions: decisionHint + " " + connectionHint,
    transcription:
      "audio.cpp downloads missing models on first use. Cloud services receive microphone audio.",
    playback: settings.readback
      ? "Cloud voices receive spoken text. Google Cloud TTS requires ADC. " +
        connectionHint
      : "Choose when to speak to configure text to speech. Saved voice settings are retained.",
    context: "Stop voice before opening private content.",
  };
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
              ? "Removing this model restores " + starterInput.displayName + "."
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
            detail:
              key === "transport"
                ? transcriptionTransportHint(value)
                : undefined,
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
        detail:
          model.kind === "audio-cpp" && key === "model" ? modelHint : undefined,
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
                    : selectOption(model, key, val),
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
          detail:
            key === "transport"
              ? transcriptionTransportHint(model.options.transport)
              : undefined,
          label:
            label +
            " • " +
            (choices.find(([value]) => value === model.options[key])?.[1] ??
              "Choose…"),
          value: () => setVoiceDraft({ ...voiceDraft, choosing: key }),
        });
    }
    const save = (label: string, makeDefault?: boolean) => ({
      label,
      value: () => {
        try {
          if (
            updateConfig(
              {
                transcriptions: saveTranscription(
                  models,
                  model,
                  original,
                  makeDefault,
                ),
              },
              "Saved. Restart voice to apply.",
            )
          )
            back();
        } catch (e) {
          setError((e as Error).message);
        }
      },
    });
    if (original) items.push(save("Save changes"));
    if (!original || original !== config.defaultTranscription.name)
      items.push(save("Save and use", true));
    if (original)
      items.push({
        label: "Remove transcription model",
        value: () => setVoiceDraft({ ...voiceDraft, removing: true }),
      });
    items.push({ label: "Discard changes", value: back });
  } else {
    if (!page) {
      const summary = voiceSummary(settings, config.defaultTranscription.name);
      for (const id of Object.keys(voiceSections) as VoiceSection[]) {
        items.push({
          key: id,
          label: voiceSections[id],
          summary: summary[id],
          value: () => openPage(id),
        });
      }
    } else if (page === "transcription") {
      for (const model of models.map((m) =>
        resolveTranscription(m, config.providers),
      ))
        items.push({
          section: "Transcription",
          label: model.name,
          summary:
            (config.defaultTranscription.name === model.name
              ? "Default · "
              : "") + transcriptionLabel(model),
          value: () => setVoiceDraft({ model, original: model.name }),
        });
      for (const saved of config.providers.filter(supportsTranscription)) {
        items.push({
          section: "Add a model",
          label: "Add · " + saved.name,
          summary: presets[forProvider(saved).kind].label + " · Saved",
          value: () => setVoiceDraft({ model: forProvider(saved) }),
        });
      }
      for (const k of builtins)
        items.push({
          section: "Add a model",
          label: "Add · " + presets[k].label,
          summary: k === "audio-cpp" ? "On device" : "Direct connection",
          value: () => setVoiceDraft({ model: newTranscription(k) }),
        });
    } else if (page === "decisions") {
      const selected = settings.decision;
      const section = "Decision provider";
      items.push({
        section,
        label: "Off · send requests to chat",
        choice: true,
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
          choice: true,
          checked: active,
          label: provider.name,
          summary: initialValue,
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
                        decision: {
                          provider: provider.name,
                          model: raw.trim(),
                        },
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
    } else if (page === "playback") {
      for (const [mode, label] of playbackModes)
        items.push({
          key: "speech:" + mode,
          section: "When to speak",
          label,
          choice: true,
          checked: playbackMode(settings) === mode,
          value: () =>
            void updateConfig(
              { voice: setPlaybackMode(settings, mode) },
              "Saved. Restart voice to apply.",
            ),
        });

      if (settings.readback) {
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
            choice: true,
            checked: current,
            detail: current
              ? speechHint(tts)
              : "Changing providers resets model, voice and transport. Streaming stays as selected.",
            summary: connection
              ? undefined
              : provider === "native" || provider === "audio-cpp"
                ? "On device"
                : "Cloud",
            value: () => {
              if (!current)
                saveTts(changeSpeechProvider(tts, { provider, connection }));
            },
          });
        }
        if (supportsTransport(tts)) {
          for (const { value, label, detail } of speechTransports) {
            items.push({
              key: "tts-transport:" + value,
              label: "Speech transport · " + label,
              detail:
                value === "realtime" &&
                tts.transport === "realtime" &&
                !tts.model
                  ? speechFieldHint(tts, "model")
                  : detail,
              choice: true,
              checked: speechTransport(tts).value === value,
              value: () => {
                if (speechTransport(tts).value !== value)
                  saveTts(setSpeechTransport(tts, value));
              },
            });
          }
        }
        if (supportsStreaming(tts))
          items.push({
            key: "streaming",
            section: "Voice options",
            label: "Stream speech audio",
            checked: tts.streaming,
            value: () => {
              saveTts({ ...tts, streaming: !tts.streaming });
            },
          });
        for (const field of ttsFields(tts)) {
          if (field.key === speechField && field.choices) {
            return (
              <MenuScreen
                key={field.key}
                title={field.label}
                description={speechHint(tts)}
                initialIndex={Math.max(
                  0,
                  field.choices.findIndex(([id]) => id === field.value),
                )}
                items={field.choices.map(([id, label]) => ({
                  key: id,
                  label,
                  choice: true,
                  checked: id === field.value,
                  value: () => {
                    if (saveTts(editTts(tts, field, id))) openPage("playback");
                  },
                }))}
              />
            );
          }
          items.push({
            key: "tts-field:" + field.key,
            section: "Voice options",
            label: field.label,
            summary:
              field.choices?.find(([id]) => id === field.value)?.[1] ??
              (field.value || "Default"),
            detail: speechFieldHint(tts, field.key) ?? speechHint(tts),
            value: () =>
              field.choices
                ? openPage("playback", field.key)
                : setPrompt({
                    title: "Text to speech · " + tts.provider,
                    label: field.label,
                    initialValue: field.value,
                    onSubmit: async (raw) => {
                      try {
                        if (saveTts(editTts(tts, field, raw))) setPrompt(null);
                      } catch {
                        setError(
                          "Check " +
                            field.label +
                            ". Clear to restore the default.",
                        );
                      }
                    },
                  }),
          });
        }
      }
    } else {
      for (const option of sharingOptions(settings)) {
        const { disabled } = option;
        items.push({
          key: option.key,
          label: disabled ? "Share control labels" : option.label,
          checked: disabled ? undefined : option.active,
          summary: disabled
            ? settings.controls
              ? "Paused"
              : "Unavailable"
            : undefined,
          detail: option.description,
          value: () => {
            if (disabled) return setError(option.description);
            updateConfig(
              { voice: { ...settings, [option.key]: !option.active } },
              "Saved. Restart voice to apply.",
            );
          },
        });
      }
    }
    items.push({ label: "Back", value: page ? () => openPage() : onBack });
  }
  return (
    <MenuScreen
      key={voiceDraft ? "editor" : "voice"}
      title={
        voiceDraft
          ? voiceDraft.original
            ? "Edit transcription model"
            : "Add transcription model"
          : page
            ? voiceSections[page]
            : "Voice"
      }
      description={
        voiceDraft
          ? transcriptionLabel(voiceDraft.model) +
            (voiceDraft.model.kind === "audio-cpp"
              ? " · On device"
              : " · Sends microphone audio to this service")
          : page
            ? descriptions[page]
            : "Global settings · Restart voice after changes. Use /voice test to check transcription."
      }
      footerHint={(item) => {
        if (item?.key?.startsWith("decision:"))
          return "Enter to choose a decision model or deployment alias.";
        if (item?.key?.startsWith("speech:"))
          return "Speak to interrupt playback.";
        switch (item?.key) {
          case "streaming":
            return streamingHint;
          default:
            return item?.checked !== undefined
              ? ""
              : "↑↓ Move · Enter Select · Esc Back";
        }
      }}
      items={items}
    />
  );
}
