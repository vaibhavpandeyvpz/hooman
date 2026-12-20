import {
  deviceChoices,
  starterInput,
  recognitionDefaults,
  validateRecognition,
  modelName,
} from "../audio-cpp/settings.js";

// Also used by the settings webview. No Node or SDK imports here.
export const presets = {
  "audio-cpp": {
    defaults: recognitionDefaults,
    label: "audio.cpp",
    fields: {
      model: "Model",
      language: "Language",
      family: "Model family (optional)",
      chunkSeconds: "Audio window in seconds (optional)",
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
      apiKey: "${secret:deepgram:api-key}",
    },
    label: "Deepgram",
    fields: {
      model: "Streaming model",
      language: "Language or multi",
      apiKey: "API key",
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
      apiKey: "${secret:openai:api-key}",
    },
    label: "OpenAI",
    fields: {
      model: "Transcription model",
      apiKey: "API key",
      language: "Language hint (optional)",
    },
  },
  litellm: {
    defaults: { model: "gpt-live-transcribe", transport: "live" },
    label: "LiteLLM",
    fields: {
      model: "Deployment alias",
      transport: "Transcription transport",
    },
  },
} as const;
export type Kind = keyof typeof presets;
export const builtins = [
  "audio-cpp",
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
  name: string = provider === "audio-cpp"
    ? starterInput.displayName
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
  const options = { ...model.options, [key]: value };
  if (
    model.kind !== "audio-cpp" ||
    key !== "model" ||
    value === model.options.model
  )
    return { ...model, options };
  const label = (id: string) =>
    id === starterInput.id ? starterInput.displayName : modelName(id);
  const automatic =
    model.name === label(model.options.model ?? "") ||
    model.name === presets["audio-cpp"].label;
  if (model.options.model === starterInput.id) delete options.language;
  delete options.family;
  delete options.chunkSeconds;
  if (value === starterInput.id) {
    options.language = recognitionDefaults.language;
    options.chunkSeconds = recognitionDefaults.chunkSeconds;
  }
  return { ...model, options, name: automatic ? label(value) : model.name };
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
  if (model.kind === "audio-cpp") validateRecognition(o);
  if (model.kind === "deepgram" && (!o.model?.trim() || !o.language?.trim()))
    throw Error("Choose a Deepgram streaming model and language.");
  if (model.kind === "bedrock" && !o.model?.trim())
    throw Error("Choose a Nova Sonic model ID.");
  if (o.apiKey !== undefined && !o.apiKey.trim())
    throw Error("Enter an API key or a credential reference.");
  if ((model.kind === "gemini" || model.kind === "openai") && !o.model?.trim())
    throw Error("Choose a transcription model.");
  if (model.kind === "litellm") {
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
  if (model.kind === "audio-cpp" && key === "device") return deviceChoices;
  if (model.kind === "litellm" && key === "transport")
    return [
      ["live", "Live captions"],
      ["file", "File after each utterance"],
    ] as const;
  return [];
}
