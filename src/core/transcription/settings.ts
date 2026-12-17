import {
  catalog,
  localChoices,
  selectLocal,
  localModel,
  localDefaults,
  defaultLocalModel,
} from "./local/catalog.js";

// Also used by the settings webview. No Node or SDK imports here.
export const presets = {
  local: {
    defaults: localDefaults,
    label: "Local",
    fields: {
      model: "Model",
      language: "Language",
      modelDir: "Custom streaming transducer folder",
      device: "Device",
      threads: "CPU threads (1–64)",
    },
  },
  "google-cloud": {
    defaults: {
      project: "",
      credentialsFile: "",
      location: "global",
      model: "long",
      language: "en-US",
    },
    label: "Google Cloud",
    fields: {
      project: "Cloud project",
      credentialsFile: "Service account JSON file (blank for ADC)",
      location: "Region",
      model: "Speech V2 model",
      language: "Language (BCP 47)",
    },
  },
  gemini: {
    defaults: { model: "gemini-3.5-transcribe-live", language: "" },
    label: "Gemini Live",
    fields: {
      model: "Transcription model",
      language: "Language hint (optional)",
    },
  },
  deepgram: {
    defaults: {
      model: "nova-3",
      language: "multi",
      secret: "deepgram:api-key",
    },
    label: "Deepgram",
    fields: {
      model: "Streaming model",
      language: "Language or multi",
      secret: "Hooman secret (service:name)",
    },
  },
  bedrock: {
    defaults: { model: "amazon.nova-2-5-sonic" },
    label: "Amazon Nova Sonic",
    fields: { model: "Nova Sonic model ID" },
  },
  openai: {
    defaults: {
      model: "gpt-live-transcribe",
      language: "",
      secret: "openai:api-key",
    },
    label: "OpenAI",
    fields: {
      model: "Transcription model",
      secret: "Hooman secret (service:name)",
      language: "Language hint (optional)",
    },
  },
  litellm: {
    defaults: { model: "gpt-live-transcribe", transport: "live" },
    label: "LiteLLM",
    fields: {
      model: "Deployment alias",
      transport: "Transport (live or file)",
    },
  },
} as const;
export type Kind = keyof typeof presets;
export const builtins = [
  "local",
  "google-cloud",
  "deepgram",
  "openai",
] as const;
export type ResolvedTranscription = {
  name: string;
  kind: Kind;
  provider: string;
  options: Record<string, string>;
};
export function newTranscription(
  provider: Kind,
  name: string = provider === "local"
    ? defaultLocalModel.name
    : presets[provider].label,
): ResolvedTranscription {
  return {
    name,
    provider,
    kind: provider,
    options: { ...presets[provider].defaults },
  };
}
export function selectOption(
  model: ResolvedTranscription,
  key: string,
  value: string,
): ResolvedTranscription {
  if (model.kind !== "local")
    return { ...model, options: { ...model.options, [key]: value } };
  const options = selectLocal(model.options, key, value);
  const label = (o: ResolvedTranscription["options"]) =>
    o.model === "custom"
      ? "Custom"
      : (catalog.find((m) => m.id === o.model)?.name ?? presets.local.label);
  const automatic =
    model.name === presets.local.label || model.name === label(model.options);
  return { ...model, options, name: automatic ? label(options) : model.name };
}
export function modelLabel(model: ResolvedTranscription) {
  const label =
    model.kind === model.provider ? presets[model.kind].label : model.provider;
  return model.name === label ? model.name : model.name + " · " + label;
}
export function validateModel(model: ResolvedTranscription) {
  for (const [key, val] of Object.entries(model.options)) {
    if (
      !Object.hasOwn(presets[model.kind].fields, key) ||
      typeof val !== "string"
    )
      throw Error("Unsupported transcription option.");
  }
  const o = model.options;
  if (model.kind === "local") localModel(o);
  if (model.kind === "deepgram" && (!o.model?.trim() || !o.language?.trim()))
    throw Error("Choose a Deepgram streaming model and language.");
  if (model.kind === "bedrock" && !o.model?.trim())
    throw Error("Choose a Nova Sonic model ID.");
  if (o.secret !== undefined && !/^[^:*\p{Cc}]+:[^:*\p{Cc}]+$/u.test(o.secret))
    throw Error("Choose a Hooman secret in service:name format.");
  if ((model.kind === "gemini" || model.kind === "openai") && !o.model?.trim())
    throw Error("Choose a transcription model.");
  if (model.kind === "litellm") {
    if (o.transport === "file" && o.model === "gpt-live-transcribe")
      throw Error("Choose a file transcription deployment for file mode.");
    if (!o.model || !["file", "live"].includes(o.transport ?? ""))
      throw Error("Set a deployment alias and live or file transport.");
  }
  if (
    model.kind === "google-cloud" &&
    (!o.project ||
      !o.model ||
      !o.language ||
      !/^([a-z0-9-]+)$/.test(o.location ?? ""))
  )
    throw Error("Set the Google project, region, model and language.");
}

export function optionChoices(model: ResolvedTranscription, key: string) {
  if (model.kind === "local") return localChoices(key);
  if (model.kind === "litellm" && key === "transport")
    return [
      ["live", "Live captions"],
      ["file", "File after each utterance"],
    ] as const;
  return [];
}
