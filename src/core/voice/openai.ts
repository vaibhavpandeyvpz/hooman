import type { OpenAIProviderOptions } from "../models/types.js";
import { resolveCredentials } from "../secrets/config.js";

// Strands still requires OpenAI 6. Voice uses the official v7 SDK for
// transcription intent and Decisions. Never inherit ambient credentials.
export async function voiceClient(options: OpenAIProviderOptions) {
  return resolvedVoiceClient(await resolveCredentials(options));
}

export function voiceBaseURL({ baseURL, apiKey }: OpenAIProviderOptions) {
  if (!baseURL && !apiKey) throw Error("Missing OpenAI key");
  return (
    (baseURL || "https://api.openai.com")
      .replace(/\/+$/, "")
      .replace(/\/v1$/, "") + "/v1"
  );
}

// File transcription has already resolved vault references in the audio worker.
export async function resolvedVoiceClient({
  apiKey,
  baseURL,
  headers,
}: OpenAIProviderOptions) {
  const { default: OpenAI } = await import("openai-voice");
  return new OpenAI({
    baseURL: voiceBaseURL({ baseURL, apiKey }),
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
