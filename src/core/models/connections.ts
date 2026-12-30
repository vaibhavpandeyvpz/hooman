import { z } from "zod";

export const extraProviders = ["deepgram", "elevenlabs", "typesafe"] as const;
const key = z.string().trim().min(1, "Enter an API key or secret reference.");
export const connectionOptions = {
  typesafe: z.strictObject({ apiKey: key }),
  deepgram: z.strictObject({ apiKey: key }),
  elevenlabs: z.strictObject({ apiKey: key }),
};
const apiKey = {
  key: "apiKey",
  label: "API key",
  kind: "string",
  sensitive: true,
} as const;
export const connectionFields = {
  typesafe: [{ ...apiKey, placeholder: "${secret:typesafe:api-key}" }],
  deepgram: [{ ...apiKey, placeholder: "${secret:deepgram:api-key}" }],
  elevenlabs: [{ ...apiKey, placeholder: "${secret:elevenlabs:api-key}" }],
};
const labels: Record<string, string> = {
  typesafe: "TypeSafe",
  deepgram: "Deepgram",
  elevenlabs: "ElevenLabs",
  google: "Google Cloud / Gemini",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  azure: "Azure OpenAI",
  xai: "xAI",
  mlx: "MLX",
  "llama-cpp": "llama.cpp",
  minimax: "MiniMax",
};
export function providerLabel(type: string) {
  return labels[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}
export function supportsLlm<T extends { provider: string }>(
  connection: T,
): connection is T & {
  provider: Exclude<T["provider"], (typeof extraProviders)[number]>;
} {
  return !extraProviders.some((type) => connection.provider === type);
}
