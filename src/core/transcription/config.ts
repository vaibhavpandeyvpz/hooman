import { supportsOpenAiVoice } from "../voice/provider.js";
import { starterInput } from "../audio-cpp/settings.js";
import {
  builtins,
  newTranscription,
  presets,
  validateModel,
  type ResolvedTranscription,
} from "./settings.js";

import type { Transcription } from "./types.js";

export type { Transcription } from "./types.js";

type Provider = { name: string; provider: string; options: object };

// Direct OpenAI models carry their own API key. A named
// OpenAI provider (even one named "openai") stays bound to its own endpoint.
function builtinKind(m: Transcription) {
  if (m.engine) return;
  if (m.provider === "openai" && !Object.hasOwn(m.options, "apiKey")) return;
  return builtins.find((k) => k === m.provider);
}
export function usesProvider(model: Transcription, name: string) {
  return model.provider === name && !builtinKind(model);
}
export function supportsTranscription(provider: Provider) {
  if (provider.provider === "deepgram") return true;
  if (builtins.some((k) => k !== "openai" && k === provider.name)) return false;
  if (provider.provider === "bedrock" || provider.provider === "google")
    return true;
  return supportsOpenAiVoice(provider);
}
export function forProvider(
  provider: Provider,
  engine?: Transcription["engine"],
): ResolvedTranscription {
  if (engine === "google-cloud") {
    if (
      provider.provider !== "google" ||
      !("auth" in provider.options) ||
      provider.options.auth !== "adc" ||
      !("project" in provider.options) ||
      !provider.options.project
    )
      throw Error(
        "Google Cloud speech needs a saved Google ADC provider with a project.",
      );
    const model = newTranscription(engine, provider.name);
    model.options.project = String(provider.options.project);
    if ("location" in provider.options && provider.options.location)
      model.options.location = String(provider.options.location);
    return { ...model, engine, provider: provider.name };
  }
  if (engine === "deepgram" && provider.provider !== "deepgram")
    throw Error("Choose a saved Deepgram provider.");
  if (provider.provider === "deepgram") {
    const model = newTranscription("deepgram", provider.name);
    delete model.options.apiKey;
    return { ...model, engine: "deepgram", provider: provider.name };
  }
  if (!supportsTranscription(provider))
    throw Error(
      "Choose a saved Bedrock, Google or OpenAI provider. Custom URLs must use HTTPS or loopback HTTP without credentials or query parameters.",
    );
  const model = newTranscription(
    provider.provider === "bedrock"
      ? "bedrock"
      : provider.provider === "google"
        ? "gemini"
        : "openai",
    provider.name,
  );
  if (model.kind === "openai") model.options.transport = "live";
  model.provider = provider.name;
  delete model.options.apiKey;

  return model;
}

export function modelFields(provider: ResolvedTranscription) {
  return Object.entries(presets[provider.kind].fields).filter(([key]) =>
    provider.engine === "google-cloud"
      ? !["project", "credentialsFile", "location"].includes(key)
      : key !== "apiKey" || Object.hasOwn(provider.options, key),
  );
}

export function resolveTranscription(
  model: Transcription,
  providers: readonly Provider[],
) {
  const kind = builtinKind(model);
  const saved = providers.find((p) => p.name === model.provider);
  const resolved = kind
    ? newTranscription(kind)
    : saved
      ? forProvider(saved, model.engine)
      : undefined;
  if (!resolved)
    throw Error('Unknown transcription provider "' + model.provider + '".');
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(model.options)) {
    if (
      (key === "apiKey" && !kind) ||
      (model.engine === "google-cloud" &&
        ["project", "credentialsFile", "location"].includes(key)) ||
      !Object.hasOwn(presets[resolved.kind].fields, key)
    )
      throw Error("Unsupported transcription option: " + key);
    if (
      typeof value !== "string" &&
      !(
        kind === "audio-cpp" &&
        ["threads", "chunkSeconds"].includes(key) &&
        Number.isInteger(value)
      )
    )
      throw Error("Invalid transcription option: " + key);
    options[key] = String(value);
  }
  if (
    resolved.kind === "audio-cpp" &&
    options.model !== undefined &&
    options.model !== starterInput.id
  ) {
    delete resolved.options.chunkSeconds;
    delete resolved.options.language;
  }
  const result = {
    ...resolved,
    name: model.name,
    options: { ...resolved.options, ...options },
  };
  validateModel(result);
  return result;
}

export function validateTranscriptions(
  models: Transcription[] | undefined,
  providers: readonly Provider[],
) {
  if (!models) return;
  if (!models.length || models.filter((m) => m.default).length > 1)
    throw Error("Choose one default transcription model.");
  const names = new Set<string>();
  for (const m of models) {
    if (!m.name.trim() || names.has(m.name))
      throw Error("Choose a unique transcription model name.");
    names.add(m.name);
    resolveTranscription(m, providers);
  }
}
export function defaultTranscription(models: Transcription[]) {
  return models.find((m) => m.default) ?? models[0]!;
}
export function saveTranscription(
  models: Transcription[],
  draft: ResolvedTranscription,
  original?: string,
  makeDefault = !original || defaultTranscription(models).name === original,
) {
  validateModel(draft);
  const { name, provider, kind } = draft;
  if (
    !name.trim() ||
    models.some((m) => m.name === name && m.name !== original)
  )
    throw Error("Choose a unique transcription model name.");
  const options: Transcription["options"] = {};
  for (const [key] of modelFields(draft)) {
    const value = draft.options[key];
    if (value)
      options[key] =
        kind === "audio-cpp" && ["threads", "chunkSeconds"].includes(key)
          ? Number(value)
          : value;
  }
  const entry = {
    name,
    provider,
    ...(draft.engine && { engine: draft.engine }),
    options,
    default: makeDefault,
  };
  const next = models.map((m) =>
    m.name === original ? entry : makeDefault ? { ...m, default: false } : m,
  );
  if (!original) next.push(entry);
  return next;
}
export function defaultTranscriptions() {
  return saveTranscription([], newTranscription("audio-cpp"));
}
export function removeTranscription(models: Transcription[], name: string) {
  const remaining = models.filter((m) => m.name !== name);
  return remaining.length ? remaining : defaultTranscriptions();
}
