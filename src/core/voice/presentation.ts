import { modelName, modelHint, starterOutput } from "../audio-cpp/settings.js";
import { usesProvider, type Transcription } from "../transcription/config.js";
import { playbackMode, type VoiceSettings } from "./types.js";
import { resolveTts, speechTransport, type Tts } from "../tts/settings.js";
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

export function speechLabel(settings?: Tts) {
  const speech = resolveTts(settings);
  const name =
    speech.connection ??
    (speech.provider === "audio-cpp"
      ? "audio.cpp · " +
        (speech.model === starterOutput.id
          ? starterOutput.displayName
          : modelName(speech.model)) +
        (speech.voice ? " · " + speech.voice : "")
      : speech.provider === "native"
        ? "System"
        : "ElevenLabs");
  return speech.transport ? name + " · " + speechTransport(speech).label : name;
}

export function voiceSummary(settings: VoiceSettings, transcription: string) {
  const mode = playbackMode(settings);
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
          speechLabel(settings.tts),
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
export const streamingHint =
  "Play audio as it arrives or wait for a complete line. This keeps the selected transport.";

export function speechFieldHint(speech: Tts, key: string) {
  if (speech.provider === "audio-cpp") {
    if (key === "model") return modelHint;
    if (key === "voice") return "Use a voice ID supported by this model.";
    if (key === "voiceFile")
      return "Optional file relative to the model, e.g. embeddings/{voice}.safetensors. Clear for built-in voices.";
    if (key === "speed") return "Only set a speed if supported by the model.";
  }
  if (key === "model" && speech.transport === "realtime") {
    if (!speech.model)
      return "The Speech API default is still selected. Enter a live model or deployment alias.";
    if (speech.provider === "gemini")
      return "Choose a Gemini Live model available in this connection’s region.";
    return "Use the exact model or deployment alias served by /realtime.";
  }
  if (
    key === "voice" &&
    (speech.provider === "openai" || speech.provider === "litellm")
  ) {
    switch (speechTransport(speech).value) {
      case "auto":
        return "Leave blank for alloy on the Speech API and the service default on Realtime.";
      case "realtime":
        return "Clear the voice to use the Realtime service default.";
      case "speech":
        return "Clear the voice to use alloy.";
    }
  }
  if (key === "instructions" && speech.transport === "realtime")
    return "Describe pace and tone here. Realtime models can paraphrase spoken text.";
  if (
    key === "speed" &&
    (speech.provider === "openai" || speech.provider === "litellm")
  )
    return "Speed applies to the Speech API. Choosing Realtime clears this value.";
  return undefined;
}

export function transcriptionTransportHint(transport: string | undefined) {
  return transport === "file"
    ? "Upload one WAV per utterance. Use a file transcription deployment alias."
    : "Stream microphone audio for live captions. Use a live transcription deployment alias.";
}

export function speechHint(speech: Tts) {
  switch (speech.provider) {
    case "audio-cpp":
      return "Runs on device. Hooman downloads missing files on first use.";
    case "native":
      return "Uses installed system voices. Clear the voice name to use the system default.";
    case "elevenlabs":
      return "Use a voice ID and a Hooman secret name such as elevenlabs:api-key. Never enter the API key here.";
    case "google":
      return "Google Cloud can retry with a complete line if the voice rejects streaming before playback.";
    case "gemini":
      return "Use a Google API key or ADC. For Realtime, choose a Live model available in your connection's region.";
    case "litellm":
    case "openai":
      return "Enter the exact model or deployment alias. Changing transport keeps the model and voice.";
  }
}
export function transcriptionLabel(model: ResolvedTranscription) {
  const engine = presets[model.kind].label;
  const saved =
    model.provider !== model.kind ||
    (model.kind === "openai" && !Object.hasOwn(model.options, "apiKey"));
  const label = saved ? engine + " · " + model.provider : engine;
  return model.kind === "litellm"
    ? label + (model.options.transport === "file" ? " · File" : " · Live")
    : label;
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
