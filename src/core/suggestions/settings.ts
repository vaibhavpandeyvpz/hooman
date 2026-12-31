export const suggestionModes = ["off", "simple", "full"] as const;
export type SuggestionMode = (typeof suggestionModes)[number];
export const defaultSuggestionMode = "simple";
export const suggestionDelayMs = 300;
export const suggestionLabels = {
  off: "Off",
  simple: "Simple",
  full: "Full prompt",
};
export const suggestionDescriptions = {
  off: "Skip suggestions and background requests.",
  simple: "Use only recent messages, without tools.",
  full: "Use the full conversation and tool definitions. Reuse the prompt cache when available.",
};
