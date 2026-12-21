import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Config } from "../src/core/config.js";
import { completeOnboardingConfig } from "../src/core/utils/onboarding-config.js";

test("fresh configs and local setup offer both 128K presets per provider", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-presets-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const defaults = new Config(join(dir, "defaults.json"));
  const expected = {
    "llama-cpp": [
      "unsloth/gemma-4-E2B-it-GGUF:Q4_K_M",
      "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
    ],
    mlx: [
      "mlx-community/gemma-4-e2b-it-OptiQ-4bit",
      "mlx-community/Qwen3.5-2B-OptiQ-4bit",
    ],
  };
  for (const provider of ["llama-cpp", "mlx"] as const) {
    const path = join(dir, provider + ".json");
    await completeOnboardingConfig(
      { provider, providerOptions: {} },
      undefined,
      path,
    );
    const setup = new Config(path);
    const models = setup.llms;
    for (const config of [defaults, setup]) {
      assert.equal(config.defaultTranscription.provider, "audio-cpp");
      assert.equal(
        config.defaultTranscription.options.model,
        "audio-cpp/audio.cpp-gguf/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
      );
      assert.equal(config.voice.tts?.provider, "audio-cpp");
      assert.equal(
        config.voice.tts?.model,
        "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
      );
      assert.equal(config.voice.tts?.voice, "alba");
      const entry = config.providers.find((p) => p.provider === provider);
      assert.deepEqual(entry?.options, {
        promptCache: provider === "mlx" ? {} : true,
      });
    }
    const options = expected[provider].map((model) => ({
      model,
      context: 131072,
    }));
    const name = provider === "mlx" ? "mlx" : "llama.cpp";
    assert.deepEqual(
      defaults.llms.filter((m) => m.provider === name).map((m) => m.options),
      options,
    );
    assert.deepEqual(
      models.map((m) => m.options),
      options,
    );
    assert.deepEqual(
      models.map((m) => m.metadata?.name),
      expected[provider],
    );
    assert.deepEqual(
      models.map((m) => m.default),
      [true, false],
    );
  }
});
