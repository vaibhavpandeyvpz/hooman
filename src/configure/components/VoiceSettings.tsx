import {
  playbackMode,
  playbackModes,
  setPlaybackMode,
} from "../../core/voice/types.js";
import {
  sharingOptions,
  voiceSections,
  voiceSummary,
  connectionHint,
  speechHint,
} from "../../core/voice/presentation.js";
import {
  changeModel,
  draftFields,
  modelChoices,
  modelGroups,
  modelNotes,
  modelRows,
  modelSource,
  saveModel,
  toggleDecisions,
  type ModelDraft,
  type ModelGroup,
  type ModelUpdate,
} from "../../core/voice/models.js";
import type { Config, ConfigData } from "../../core/config.js";
import type { MenuItem, PromptState } from "../types.js";
import { Confirmation, MenuScreen, type ExpansionState } from "./MenuScreen.js";

export type VoiceDraft = {
  model: ModelDraft;
  original?: string;
  choosing?: string;
  removing?: boolean;
};
export type VoicePage = ModelGroup | "playback" | "context";
type Props = {
  expansion?: ExpansionState;
  page?: VoicePage;
  openPage(page?: VoicePage): void;
  config: Config;
  voiceDraft: VoiceDraft | null;
  setVoiceDraft(value: VoiceDraft | null): void;
  setPrompt(value: PromptState | null): void;
  updateConfig(partial: Partial<ConfigData>, message: string): boolean;
  setError(message: string): void;
  onBack(): void;
  openProviders(): void;
};
export function VoiceSettings({
  expansion,
  config,
  page,
  openPage,
  voiceDraft,
  setVoiceDraft,
  setPrompt,
  updateConfig,
  setError,
  onBack,
  openProviders,
}: Props) {
  const settings = config.voice;
  const summary = voiceSummary(settings);
  const items: MenuItem[] = [];
  const back = () => setVoiceDraft(null);
  function save(build: () => ModelUpdate) {
    try {
      if (updateConfig(build(), "Saved. Restart voice to apply.")) back();
    } catch (error) {
      setError((error as Error).message);
    }
  }
  if (!page || page === "playback" || page === "context") {
    if (!page) {
      items.push(
        {
          label: voiceSections.playback,
          summary: summary.playback,
          value: () => openPage("playback"),
        },
        {
          label: "Manage speech models",
          summary: "Models → Speech",
          value: () => openPage("speech"),
        },
        {
          label: voiceSections.context,
          summary: summary.context,
          value: () => openPage("context"),
        },
      );
    } else if (page === "playback") {
      for (const [mode, label] of playbackModes)
        items.push({
          label,
          choice: mode === playbackMode(settings),
          value: () => save(() => ({ voice: setPlaybackMode(settings, mode) })),
        });
    } else {
      for (const option of sharingOptions(settings))
        items.push({
          key: option.key,
          label: option.disabled ? "Share control labels" : option.label,
          checked: option.disabled ? undefined : option.active,
          summary: option.disabled
            ? settings.controls
              ? "Paused"
              : "Unavailable"
            : undefined,
          detail: option.description,
          value: () => {
            if (option.disabled) return setError(option.description);
            save(() => ({
              voice: { ...settings, [option.key]: !option.active },
            }));
          },
        });
    }
    items.push({ label: "Back", value: page ? () => openPage() : onBack });
    return (
      <MenuScreen
        key={page ?? "voice"}
        title={page ? voiceSections[page] : "Voice"}
        description={
          page === "context"
            ? "Stop voice before opening private content."
            : page === "playback"
              ? "Choose when to speak. Speak to interrupt playback."
              : "Manage decisions and transcription in Models. Restart voice after changes."
        }
        items={items}
      />
    );
  }
  const rows = modelRows(page, config);
  const choices = modelChoices(page, config);
  const title = modelGroups[page];
  if (!voiceDraft) {
    if (page === "decisions" && rows.length)
      items.push({
        label: "Enable voice decisions",
        checked: !!settings.decision,
        value: () => save(() => toggleDecisions(config, !settings.decision)),
      });
    const first = choices[0];
    items.push(
      first
        ? {
            label: "Add model",
            value: () => setVoiceDraft({ model: first.draft }),
          }
        : {
            label: "Add provider",
            detail: "Choose TypeSafe, Google or OpenAI.",
            value: openProviders,
          },
    );
    for (const { draft, subtitle, active } of rows)
      items.push({
        key: draft.name,
        label: draft.name,
        isDefault: active,
        boldSubstring: draft.name,
        summary: subtitle,
        value: () => setVoiceDraft({ model: draft, original: draft.name }),
      });
    items.push({ label: "Back", value: onBack });
    return (
      <MenuScreen
        key={page}
        title={title}
        description={modelNotes[page]}
        items={items}
        filterable
      />
    );
  }
  const { original, model, choosing } = voiceDraft;
  const edit = (next: ModelDraft) => setVoiceDraft({ model: next, original });
  const current = rows.find((r) => r.draft.name === original);
  if (voiceDraft.removing && original)
    return (
      <Confirmation
        title="Remove model?"
        description={
          original +
          (page === "decisions" && rows.length === 1
            ? " · Voice decisions will turn off."
            : "")
        }
        cancelLabel="Keep model"
        onCancel={() => edit(model)}
        confirmLabel="Remove model"
        onConfirm={() =>
          save(() => changeModel(config, page, original, "remove"))
        }
      />
    );
  const fields = draftFields(model);
  const source = choices.findIndex(
    (c) => modelSource(c.draft) === modelSource(model),
  );
  if (choosing === "provider")
    return (
      <MenuScreen
        key="provider"
        title="Choose provider"
        description={connectionHint}
        initialIndex={Math.max(0, source)}
        filterable
        items={choices.map((c, i) => ({
          label: c.label,
          choice: i === source,
          value: () =>
            edit(i === source ? model : { ...c.draft, name: model.name }),
        }))}
      />
    );
  if (choosing) {
    const f = fields.find((f) => f.key === choosing)!;
    const options = f.choices!;
    return (
      <MenuScreen
        key={choosing}
        title={f.label}
        description={f.note}
        initialIndex={Math.max(
          0,
          options.findIndex(([v]) => v === f.value),
        )}
        items={options.map(([value, label]) => ({
          label,
          choice: value === f.value,
          value: () => edit(f.apply(value)),
        }))}
      />
    );
  }
  const editor =
    (original ? "Edit " : "Add ") +
    (page === "decisions" ? "decision" : page) +
    " model";
  const choose = (key: string) =>
    setVoiceDraft({ ...voiceDraft, choosing: key });
  items.push(
    {
      label: "Name · " + (model.name || "Not set"),
      value: () =>
        setPrompt({
          title: editor,
          label: "Name",
          initialValue: model.name,
          onSubmit: (value) => {
            if (!value.trim()) throw Error("Enter a model name.");
            edit({ ...model, name: value.trim() });
            setPrompt(null);
          },
        }),
    },
    {
      label: "Provider · " + (choices[source]?.label ?? "Direct connection"),
      value: () => choose("provider"),
    },
  );
  for (const f of fields.sort(
    (a, b) => Number(!!a.advanced) - Number(!!b.advanced),
  )) {
    const value =
      f.choices?.find(([id]) => id === f.value)?.[1] ??
      (f.sensitive && f.value ? "[REDACTED]" : f.value || "Default");
    items.push({
      key: f.key,
      advanced: f.advanced,
      label: f.label + " · " + value,
      detail: f.note,
      value: () =>
        f.choices?.length
          ? choose(f.key)
          : setPrompt({
              title: editor,
              label: f.label,
              initialValue: f.value,
              credential: f.sensitive,
              note: f.note,
              onSubmit: (value) => {
                try {
                  edit(f.apply(value));
                  setPrompt(null);
                } catch {
                  setError(
                    "Check " + f.label + ". Clear to restore the default.",
                  );
                }
              },
            }),
    });
  }
  items.push({
    label: original ? "Save changes" : "Save model",
    value: () => save(() => saveModel(config, model, original)),
  });
  if (original && current) {
    if (!current.active)
      items.push({
        label: "Save and set default",
        value: () =>
          save(() => {
            const updated = saveModel(config, model, original);
            return changeModel(
              {
                voice: settings,
                transcriptions: config.transcriptions,
                providers: config.providers,
                ...updated,
              },
              page,
              model.name.trim(),
              "default",
            );
          }),
      });
    if (!current.active || (page === "decisions" && rows.length === 1))
      items.push({
        label: "Remove model",
        value: () => setVoiceDraft({ ...voiceDraft, removing: true }),
      });
  }
  items.push({ label: "Cancel", value: back });
  return (
    <MenuScreen
      key="editor"
      expansion={expansion}
      title={editor}
      description={
        model.group === "speech" ? speechHint(model.settings) : modelNotes[page]
      }
      filterable
      items={items}
    />
  );
}
