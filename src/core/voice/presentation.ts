import { usesProvider, type Transcription } from "../transcription/config.js";
import { playbackMode, type VoiceSettings } from "./types.js";
import { resolveTts, type Tts } from "../tts/settings.js";
import {
  presets,
  type ResolvedTranscription,
} from "../transcription/settings.js";

export const voiceSections = {
  transcription: "Transcription models",
  decisions: "Voice decisions",
  playback: "Spoken replies",
  context: "Window sharing",
};
export type VoiceSection = keyof typeof voiceSections;

export function voiceSummary(settings: VoiceSettings, transcription: string) {
  const mode = playbackMode(settings);
  const speech = resolveTts(settings.tts);
  return {
    transcription,
    decisions: settings.decision
      ? settings.decision.provider + " · " + settings.decision.model
      : "Off · Direct to chat",
    playback:
      mode === "off"
        ? "Off"
        : (mode === "final" ? "Final only" : "Progress + final") +
          " · " +
          (speech.connection ??
            (speech.provider === "native" ? "System" : "ElevenLabs")),
    context:
      sharingOptions(settings)
        .filter((x) => x.active)
        .map((x) => x.short)
        .join(" · ") || "Off",
  };
}

export function sharingOptions(settings: VoiceSettings) {
  const available = !!settings.decision && !!settings.foreground;
  return [
    {
      key: "foreground",
      disabled: false,
      short: "Window",
      label: "Share foreground window details",
      active: !!settings.foreground,
      description:
        "The active app and window title can reach your chat model and enter chat history.",
    },
    {
      key: "controls",
      short: "Controls",
      label: "Share control labels for named clicks",
      active: available && !!settings.controls,
      disabled: !available,
      description: available
        ? "Send up to 32 potentially private labels to the decision provider, even with screenshots off."
        : (settings.controls ? "Paused. " : "") +
          "Enable voice decisions and foreground sharing to use named clicks.",
    },
    {
      key: "screenshot",
      disabled: false,
      short: "Screenshots",
      label: "Share screenshots",
      active: !!settings.screenshot,
      description:
        "Sample the focused window for image-capable chat models. Images can enter chat history.",
    },
  ] as const;
}

export const decisionHint =
  "Use a saved OpenAI, LiteLLM or Google provider for confirmed transcripts. Google ADC requires global, us or eu.";
export const connectionHint =
  "Add connections under Models. OpenAI gateways require HTTPS or loopback HTTP.";
export function speechHint(speech: Tts) {
  switch (speech.provider) {
    case "native":
      return "Uses installed system voices. Clear the voice name to use the system default.";
    case "elevenlabs":
      return "Use a voice ID and a Hooman secret name such as elevenlabs:api-key. Never enter the API key here.";
    case "google":
      return "Use Google ADC. Disable streaming for voices that require complete lines.";
    case "gemini":
      return "Use a Google API key or ADC. For Realtime, choose a Live model available in your connection's region.";
    case "litellm":
    case "openai":
      return "Use the exact model or deployment name. Leave voice blank for the transport default.";
  }
}
export function transcriptionLabel(model: ResolvedTranscription) {
  const engine = presets[model.kind].label;
  const saved =
    model.provider !== model.kind ||
    (model.kind === "openai" && !Object.hasOwn(model.options, "apiKey"));
  return saved ? engine + " · " + model.provider : engine;
}

export function providerUses(
  name: string,
  llms: readonly { provider: string }[],
  models: readonly Transcription[] = [],
  voice: VoiceSettings = {},
) {
  const uses: string[] = [];
  const chats = llms.filter((m) => m.provider === name).length;
  if (chats) uses.push(chats === 1 ? "1 chat model" : chats + " chat models");
  if (models.some((m) => usesProvider(m, name))) uses.push("Transcription");
  if (voice.decision?.provider === name) uses.push("Voice decisions");
  if (voice.tts?.connection === name) uses.push("Spoken replies");
  return uses;
}
