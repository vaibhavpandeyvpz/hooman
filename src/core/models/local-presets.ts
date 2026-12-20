/** Shared by setup, the CLI and the VS Code settings editor. */
export const LOCAL_CONTEXT_TOKENS = 131072;

export const LOCAL_MODEL_PRESETS = {
  "llama-cpp": [
    {
      // The official Gemma QAT GGUF has an empty metadata key that crashes
      // llama.cpp during load. Use the Unsloth conversion.
      id: "unsloth/gemma-4-E2B-it-GGUF:Q4_K_M",
      displayName: "Gemma 4 E2B (llama.cpp)",
    },
    {
      id: "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
      displayName: "Qwen3.5 2B (llama.cpp)",
    },
  ],
  mlx: [
    {
      id: "mlx-community/gemma-4-e2b-it-OptiQ-4bit",
      displayName: "Gemma 4 E2B (MLX)",
    },
    {
      id: "mlx-community/Qwen3.5-2B-OptiQ-4bit",
      displayName: "Qwen3.5 2B (MLX)",
    },
  ],
} as const;

// Starter values only. Both editors accept other local paths and Hub files.
export const LOCAL_VOICE_PRESETS = {
  "audio-cpp": {
    transcription: {
      id: "audio-cpp/audio.cpp-gguf/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
      displayName: "Cohere Transcribe 2.0 Nano",
      language: "en",
      chunkSeconds: 5,
    },
    speech: {
      id: "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
      displayName: "Pocket TTS",
      voice: "alba",
      voiceFile: "embeddings/{voice}.safetensors",
    },
  },
} as const;

export function defaultLocalLlms() {
  return (["llama-cpp", "mlx"] as const).flatMap((provider) =>
    LOCAL_MODEL_PRESETS[provider].map(({ id, displayName }) => ({
      name: displayName,
      provider: provider === "llama-cpp" ? "llama.cpp" : "mlx",
      options: { model: id, context: LOCAL_CONTEXT_TOKENS },
      default: false,
    })),
  );
}
