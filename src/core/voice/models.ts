import { modelName, modelHint, starterOutput } from "../audio-cpp/settings.js";
import {
  supportsDecisions,
  decisionModel,
  type DecisionSettings,
} from "../decisions/settings.js";
import {
  forProvider,
  modelFields,
  resolveTranscription,
  saveTranscription,
  supportsTranscription,
  type Transcription,
} from "../transcription/config.js";
import {
  newTranscription,
  optionChoices,
  selectOption,
  type ResolvedTranscription,
} from "../transcription/settings.js";
import {
  changeSpeechProvider,
  defaultTts,
  editTts,
  resolveTts,
  setSpeechTransport,
  speechTransport,
  speechTransports,
  supportsStreaming,
  supportsTransport,
  ttsChoices,
  ttsFields,
  type Tts,
} from "../tts/settings.js";
import {
  speechFieldHint,
  streamingHint,
  transcriptionLabel,
  transcriptionTransportHint,
} from "./presentation.js";
import {
  activeModel,
  VoiceOptionsSchema,
  type VoiceSettings,
} from "./types.js";

export const modelGroups = {
  decisions: "Decisions",
  transcription: "Transcription",
  speech: "Voice",
} as const;
export const modelTabs = {
  providers: "Providers",
  llm: "LLMs",
  ...modelGroups,
} as const;
export type ModelGroup = keyof typeof modelGroups;
export function modelEditorTitle(group: ModelGroup, editing: boolean) {
  const kind =
    group === "decisions" ? "decision" : modelGroups[group].toLowerCase();
  return (editing ? "Edit " : "Add ") + kind + " model";
}
export const modelNotes = {
  decisions:
    "Voice decisions send confirmed transcripts to the default model. Turn them off to send transcripts directly to chat.",
  transcription:
    "Cloud models receive microphone audio. Use /voice test to check the default model.",
  speech: "Cloud voices receive the text Hooman reads aloud.",
};
export type ModelData = {
  voice: VoiceSettings;
  transcriptions: Transcription[];
  providers: readonly { name: string; provider: string; options: object }[];
};
export type ModelDraft = { name: string } & (
  | { group: "decisions"; settings: DecisionSettings }
  | { group: "transcription"; settings: ResolvedTranscription }
  | { group: "speech"; settings: Tts }
);
export type ModelRow = { draft: ModelDraft; subtitle: string; active: boolean };
export type ModelUpdate =
  { voice: VoiceSettings } | { transcriptions: Transcription[] };

function decisions({ voice }: ModelData) {
  return (
    voice.decisions ??
    (voice.decision
      ? [
          {
            name: voice.decision.model,
            settings: voice.decision,
            default: true,
          },
        ]
      : [])
  );
}
function speech({ voice }: ModelData) {
  if (voice.speech) return voice.speech;
  const settings = voice.tts ?? defaultTts();
  const t = resolveTts(settings);
  const name =
    t.provider === "native"
      ? "System voice"
      : t.model === starterOutput.id
        ? starterOutput.displayName
        : modelName(t.model);
  return [{ name, settings, default: true }];
}
export function modelRows(group: ModelGroup, data: ModelData): ModelRow[] {
  if (group === "transcription") {
    const current = activeModel(data.transcriptions);
    return data.transcriptions.map((row) => {
      const settings = resolveTranscription(row, data.providers);
      return {
        draft: { group, name: row.name, settings },
        active: row.name === current?.name,
        subtitle: [
          transcriptionLabel(settings),
          modelName(settings.options.model ?? ""),
          settings.options.language,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    });
  }
  if (group === "decisions") {
    const rows = decisions(data),
      current = activeModel(rows);
    return rows.map(({ name, settings }) => ({
      draft: { group, name, settings },
      active: name === current?.name,
      subtitle: settings.provider + " · " + settings.model,
    }));
  }
  const rows = speech(data),
    current = activeModel(rows);
  return rows.map(({ name, settings }) => {
    const t = resolveTts(settings);
    return {
      draft: { group, name, settings },
      active: name === current?.name,
      subtitle: [
        t.connection ??
          (t.provider === "audio-cpp"
            ? "audio.cpp"
            : t.provider === "native"
              ? "Native"
              : "ElevenLabs"),
        modelName(t.model),
        t.voice,
        t.transport && speechTransport(t).label,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });
}
export function modelChoices(
  group: ModelGroup,
  { providers }: ModelData,
): { label: string; draft: ModelDraft }[] {
  if (group === "decisions")
    return providers.filter(supportsDecisions).map((p) => ({
      label: p.name,
      draft: {
        group,
        name: "",
        settings: { provider: p.name, model: decisionModel(p) },
      },
    }));
  if (group === "speech")
    return ttsChoices(providers)
      .filter((c) => c.connection || c.provider !== "elevenlabs")
      .map((c) => ({
        label: c.label,
        draft: {
          group,
          name: "",
          settings: changeSpeechProvider(defaultTts(), c),
        },
      }));
  const models = [newTranscription("audio-cpp")];
  for (const p of providers.filter(supportsTranscription)) {
    models.push(forProvider(p));
    if (
      p.provider === "google" &&
      "auth" in p.options &&
      p.options.auth === "adc" &&
      "project" in p.options &&
      p.options.project
    )
      models.push(forProvider(p, "google-cloud"));
  }
  return models.map((settings) => ({
    label: transcriptionLabel(settings),
    draft: { group, name: "", settings },
  }));
}
export function modelSource(draft: ModelDraft) {
  if (draft.group === "decisions") return draft.settings.provider;
  if (draft.group === "speech")
    return JSON.stringify([draft.settings.provider, draft.settings.connection]);
  return JSON.stringify([
    draft.settings.kind,
    draft.settings.provider,
    draft.settings.engine,
    Object.hasOwn(draft.settings.options, "apiKey"),
  ]);
}

type Field = {
  key: string;
  label: string;
  value: string;
  choices?: readonly (readonly [string, string])[];
  note?: string;
  sensitive?: boolean;
  advanced?: boolean;
  apply: (value: string) => ModelDraft;
};
export function draftFields(draft: ModelDraft): Field[] {
  if (draft.group === "decisions")
    return [
      {
        key: "model",
        label: "Model ID",
        value: draft.settings.model,
        apply: (model) => ({
          ...draft,
          settings: { ...draft.settings, model },
        }),
      },
    ];
  if (draft.group === "transcription") {
    const m = draft.settings;
    return modelFields(m).map(([key, label]) => ({
      key,
      label,
      value: m.options[key] ?? (key === "transport" ? "live" : ""),
      sensitive: key === "apiKey",
      advanced: ["family", "device", "threads", "chunkSeconds"].includes(key),
      choices: optionChoices(m, key),
      note:
        key === "transport"
          ? transcriptionTransportHint(m.options.transport)
          : m.kind === "audio-cpp" && key === "model"
            ? modelHint
            : undefined,
      apply: (value) => ({
        ...draft,
        settings: selectOption(m, key, value.trim()),
      }),
    }));
  }
  const t = draft.settings;
  const fields: Field[] = [];
  if (supportsTransport(t))
    fields.push({
      key: "transport",
      label: "Speech transport",
      value: speechTransport(t).value,
      note: speechTransport(t).detail,
      choices: speechTransports.map((o) => [o.value, o.label]),
      apply: (value) => ({
        ...draft,
        settings: setSpeechTransport(
          t,
          speechTransports.find((o) => o.value === value)!.value,
        ),
      }),
    });
  for (const f of ttsFields(t))
    fields.push({
      ...f,
      advanced: [
        "family",
        "voiceFile",
        "device",
        "threads",
        "stability",
        "similarityBoost",
        "style",
        "instructions",
      ].includes(f.key),
      note: speechFieldHint(t, f.key),
      apply: (value) => ({ ...draft, settings: editTts(t, f, value) }),
    });
  if (supportsStreaming(t))
    fields.push({
      key: "streaming",
      label: "Stream speech audio",
      value: String(t.streaming),
      choices: [
        ["true", "On"],
        ["false", "Off"],
      ],
      note: streamingHint,
      apply: (value) => ({
        ...draft,
        settings: { ...t, streaming: value === "true" },
      }),
    });
  return fields;
}

function updateRows<T>(
  rows: { name: string; settings: T; default: boolean }[],
  name: string,
  settings: T,
  original?: string,
) {
  const entry = {
    name,
    settings,
    default: !rows.length || activeModel(rows)?.name === original,
  };
  return original
    ? rows.map((r) => (r.name === original ? entry : r))
    : [...rows, entry];
}
function withVoice(data: ModelData, change: VoiceSettings) {
  return { voice: VoiceOptionsSchema.parse({ ...data.voice, ...change }) };
}
export function saveModel(
  data: ModelData,
  draft: ModelDraft,
  original?: string,
): ModelUpdate {
  const name = draft.name.trim();
  const rows = modelRows(draft.group, data);
  if (!name || rows.some((r) => r.draft.name === name && name !== original))
    throw Error("Enter a unique model name.");
  if (original && !rows.some((r) => r.draft.name === original))
    throw Error("This model has been removed.");
  if (draft.group === "decisions" && !draft.settings.model.trim())
    throw Error("Enter a decision model ID.");
  switch (draft.group) {
    case "transcription":
      return {
        transcriptions: saveTranscription(
          data.transcriptions,
          { ...draft.settings, name },
          original,
          !rows.length ||
            rows.some((r) => r.active && r.draft.name === original),
        ),
      };
    case "speech":
      return withVoice(data, {
        speech: updateRows(speech(data), name, draft.settings, original),
      });
    case "decisions":
      return withVoice(data, {
        decisions: updateRows(decisions(data), name, draft.settings, original),
        decisionsEnabled: data.voice.decisionsEnabled ?? !!data.voice.decision,
      });
  }
}
export function toggleDecisions(data: ModelData, enabled: boolean) {
  return withVoice(data, {
    decisions: decisions(data),
    decisionsEnabled: enabled,
  });
}
export function changeModel(
  data: ModelData,
  group: ModelGroup,
  name: string,
  action: "default" | "remove",
): ModelUpdate {
  function change<T extends { name: string; default: boolean }>(rows: T[]) {
    if (!rows.some((r) => r.name === name)) throw Error("Model not found.");
    if (action === "default")
      return rows.map((r) => ({ ...r, default: r.name === name }));
    if (
      activeModel(rows)?.name === name &&
      !(group === "decisions" && rows.length === 1)
    )
      throw Error("Set another model as default first.");
    return rows.filter((r) => r.name !== name);
  }
  switch (group) {
    case "transcription":
      return { transcriptions: change(data.transcriptions) };
    case "speech":
      return withVoice(data, { speech: change(speech(data)) });
    case "decisions": {
      const rows = change(decisions(data));
      return withVoice(data, {
        decisions: rows,
        decisionsEnabled:
          rows.length > 0 &&
          (data.voice.decisionsEnabled ?? !!data.voice.decision),
      });
    }
  }
}
