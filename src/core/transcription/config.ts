import { localModel } from "./local/catalog.js";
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

// Secret-backed direct models explicitly store a vault reference. A named
// OpenAI provider (even one named "openai") stays bound to its own endpoint.
function builtinKind(m: Transcription) {
  if (m.provider === "openai" && !Object.hasOwn(m.options, "secret")) return;
  return builtins.find((k) => k === m.provider);
}
export function usesProvider(model: Transcription, name: string) {
  return model.provider === name && !builtinKind(model);
}
export function supportsTranscription(provider: Provider) {
  if (builtins.some((k) => k !== "openai" && k === provider.name)) return false;
  if (provider.provider === "bedrock" || provider.provider === "google")
    return true;
  if (provider.provider !== "openai") return false;
  if (!("baseURL" in provider.options) || !provider.options.baseURL)
    return true;
  const url =
    typeof provider.options.baseURL === "string"
      ? URL.parse(provider.options.baseURL)
      : null;
  if (!url || url.username || url.password || url.search || url.hash)
    return false;
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}
export function forProvider(provider: Provider): ResolvedTranscription {
  if (!supportsTranscription(provider))
    throw Error(
      "Choose a saved Bedrock, Google or OpenAI provider. Proxy URLs must use HTTPS or loopback HTTP without credentials or query parameters.",
    );
  const url =
    "baseURL" in provider.options ? provider.options.baseURL : undefined;
  const model = newTranscription(
    provider.provider === "bedrock"
      ? "bedrock"
      : provider.provider === "google"
        ? "gemini"
        : url
          ? "litellm"
          : "openai",
    provider.name,
  );
  model.provider = provider.name;
  delete model.options.secret;

  return model;
}

export function modelFields(provider: ResolvedTranscription) {
  return Object.entries(presets[provider.kind].fields).filter(([key]) => {
    if (key === "secret") return Object.hasOwn(provider.options, key);
    if (provider.kind !== "local") return true;
    return key === "modelDir"
      ? provider.options.model === "custom"
      : key !== "language" || provider.options.model !== "custom";
  });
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
      ? forProvider(saved)
      : undefined;
  if (!resolved)
    throw Error('Unknown transcription provider "' + model.provider + '".');
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(model.options)) {
    if (
      (key === "secret" && !kind) ||
      !Object.hasOwn(presets[resolved.kind].fields, key)
    )
      throw Error("Unsupported transcription option: " + key);
    if (
      typeof value !== "string" &&
      !(kind === "local" && key === "threads" && Number.isInteger(value))
    )
      throw Error("Invalid transcription option: " + key);
    options[key] = String(value);
  }
  if (resolved.kind === "local") {
    const entry = localModel(options);
    options.model = entry?.id ?? "custom";
    options.language = entry?.language ?? "";
  }
  if (resolved.kind === "litellm" && (!options.model || !options.transport))
    throw Error("Set the transcription deployment and transport.");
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
        kind === "local" && key === "threads" ? Number(value) : value;
  }
  const entry = { name, provider, options, default: true };
  const next = models.map((m) =>
    m.name === original ? entry : { ...m, default: false },
  );
  if (!original) next.push(entry);
  return next;
}
export function defaultTranscriptions() {
  return saveTranscription([], newTranscription("local"));
}
export function removeTranscription(models: Transcription[], name: string) {
  const remaining = models.filter((m) => m.name !== name);
  return remaining.length ? remaining : defaultTranscriptions();
}
