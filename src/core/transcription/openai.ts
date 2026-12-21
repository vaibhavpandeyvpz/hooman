import type { TranscriptionProvider } from "./types.js";
import { requireKey } from "./credentials.js";
import { realtime } from "./openai-compatible.js";

export const create: TranscriptionProvider["create"] = (options, context) =>
  realtime(
    {
      base: "https://api.openai.com",
      model: options.model || "gpt-live-transcribe",
      language: options.language,
      key: requireKey(options),
    },
    context,
  );
