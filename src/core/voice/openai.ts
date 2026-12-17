import type { OpenAIProviderOptions } from "../models/types.js";
import { resolveCredentials } from "../secrets/config.js";

// Strands still requires OpenAI 6. Voice uses the official v7 SDK for
// transcription intent and Decisions. Never inherit ambient proxy credentials.
export async function voiceClient(options: OpenAIProviderOptions) {
  return resolvedVoiceClient(await resolveCredentials(options));
}

// File transcription has already resolved vault references in the audio worker.
export async function resolvedVoiceClient({
  apiKey,
  baseURL,
  headers,
}: OpenAIProviderOptions) {
  if (!baseURL && !apiKey) throw Error("Missing OpenAI key");
  const { default: OpenAI } = await import("openai-voice");
  const base = (baseURL || "https://api.openai.com")
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "");
  return new OpenAI({
    baseURL: base + "/v1",
    apiKey: apiKey || "anonymous",
    maxRetries: 0,
    organization: null,
    project: null,
    defaultHeaders: headers,
    fetch: (url, init) => {
      const h = new Headers(init?.headers);
      if (!apiKey && !new Headers(headers).has("authorization"))
        h.delete("authorization");
      return fetch(url, { ...init, headers: h, redirect: "error" });
    },
  });
}
