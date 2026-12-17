import { LlmProvider } from "../src/core/models/types.js";
import {
  catalog,
  selectLocal,
  localModel,
} from "../src/core/transcription/local/catalog.js";
import { unpack } from "../src/core/transcription/local/archive.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  resolveDevice,
  configureCudaEnv,
  cudaTarget,
} from "../src/core/transcription/local/device.js";
import { runtimeModel } from "../src/core/transcription/credentials.js";
import {
  newTranscription,
  selectOption,
} from "../src/core/transcription/settings.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Config } from "../src/core/config.js";
import {
  resolveTranscription,
  saveTranscription,
  defaultTranscriptions,
  forProvider,
} from "../src/core/transcription/config.js";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Speech packages verify integrity before extracting selected files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "voice package "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "source.txt"), "voice");
  const bytes = execFileSync("tar", ["-cf", "-", "-C", dir, "source.txt"], {
    windowsHide: true,
  });
  const asset = {
    url: "data:application/octet-stream;base64," + bytes.toString("base64"),
    size: bytes.length,
    sha: "wrong",
    name: "fixture",
    files: ["source.txt"],
  };
  const extract = () =>
    unpack(
      asset,
      dir,
      join(dir, "archive"),
      () => {},
      new AbortController().signal,
    );
  await rm(join(dir, "source.txt"));
  await assert.rejects(extract(), /checksum/);
  await assert.rejects(readFile(join(dir, "source.txt")), { code: "ENOENT" });
  asset.sha = createHash("sha256").update(bytes).digest("hex");
  await extract();
  assert.equal(await readFile(join(dir, "source.txt"), "utf8"), "voice");
});

test("Desktop voice bindings load without opening a microphone", async () => {
  const require = createRequire(import.meta.url);
  assert.equal(typeof require("sherpa-onnx-node").OnlineRecognizer, "function");
  assert.equal(
    typeof require("@picovoice/pvrecorder-node").PvRecorder,
    "function",
  );
  const {
    default: buildVad,
    VADMode,
    VADEvent,
  } = await import("@ozymandiasthegreat/vad");
  const vad = new (await buildVad())(VADMode.AGGRESSIVE, 16000);
  try {
    assert.notEqual(vad.processFrame(new Int16Array(320)), VADEvent.VOICE);
  } finally {
    vad.destroy();
  }
});

test("Auto stays on CPU without a cached runtime and CUDA paths stay private", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "voice-device-"));
  const original = process.env.HOOMAN_HOME;
  t.after(async () => {
    if (original === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = original;
    await rm(home, { recursive: true, force: true });
  });
  process.env.HOOMAN_HOME = home;
  assert.equal(resolveDevice("auto"), "cpu");
  const env = { Path: "windows", LD_LIBRARY_PATH: "linux" };
  configureCudaEnv(env);
  if (!cudaTarget) {
    assert.throws(() => resolveDevice("cuda"), /NVIDIA/);
    assert.deepEqual(env, { Path: "windows", LD_LIBRARY_PATH: "linux" });
  } else if (process.platform === "win32")
    assert.ok(env.Path.endsWith(";windows"));
  else assert.ok(env.LD_LIBRARY_PATH.endsWith(":linux"));
});

test("Local model names track model choices and preserve custom names", () => {
  const p = newTranscription("local");
  assert.equal(p.name, "Zipformer Multilingual");
  assert.equal(localModel({})?.id, p.options.model);
  assert.equal(p.options.language, "multi");
  const selected = selectOption(p, "language", "en");
  assert.equal(selected.name, "Zipformer English");
  assert.equal(localModel({ model: selected.options.model! })?.language, "en");
  assert.equal(
    selectOption({ ...selected, name: "My captions" }, "model", catalog[1]!.id)
      .name,
    "My captions",
  );
});

test("Local selections round-trip a pinned model, device and numeric threads", () => {
  const p = newTranscription("local");
  p.options = selectLocal(p.options, "language", "multi");
  assert.equal(localModel(p.options)?.language, "multi");
  p.options = selectLocal(p.options, "model", catalog[1]!.id);
  assert.equal(p.options.language, "en");
  p.options.device = "cuda";
  p.options.threads = "4";
  const [m] = saveTranscription([], p);
  assert.equal(m!.options.threads, 4);
  assert.deepEqual(resolveTranscription(m!, []), p);
  assert.equal(resolveDevice("cpu"), "cpu");
  for (const bad of [
    { threads: "0" },
    { threads: "65" },
    { threads: "2.5" },
    { model: "../bad" },
    { device: "gpu" },
    { device: "" },
    { language: "multi" },
    { model: "custom" },
  ])
    assert.throws(() => localModel({ ...p.options, ...bad }));
});

test("saved transcription models resolve to named provider references without copying credentials or endpoints", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "voice-models-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const path = join(home, "config.json");
  const init = new Config(path);
  const saved = {
    name: "LiteLLM OpenAI",
    provider: "openai",
    options: {
      baseURL: "https://example.org/v1",
      apiKey: "fixture",
      api: "chat",
    },
  };
  const p = forProvider(saved);
  p.name = "GPT Live Transcribe";
  p.options.model = "openai-gpt-live-transcribe";
  const voice = { screenshot: false };
  const effective = { readback: true, foreground: true, screenshot: false };
  const models = saveTranscription(defaultTranscriptions(), p);
  const base = JSON.parse(await readFile(path, "utf8"));
  const providers = [...init.providers, saved];
  await writeFile(
    path,
    JSON.stringify({ ...base, providers, voice, transcriptions: models }),
  );
  const config = new Config(path);
  assert.equal(config.defaultTranscription.name, p.name);
  assert.deepEqual(config.voice, effective);
  config.persist();
  const disk = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(disk.voice, voice);
  assert.deepEqual(disk.transcriptions, [
    {
      name: "Zipformer Multilingual",
      provider: "local",
      default: false,
      options: {
        model:
          "sherpa-onnx-streaming-zipformer-ar_en_id_ja_ru_th_vi_zh-2025-02-10",
        device: "cpu",
        language: "multi",
        threads: 2,
      },
    },
    {
      name: p.name,
      provider: saved.name,
      options: { model: p.options.model, transport: "live" },
      default: true,
    },
  ]);
  assert.deepEqual(new Config(path).voice, effective);
  const renamed = { ...saved, name: "Proxy" };
  const transcriptions = disk.transcriptions.map((m: { provider: string }) =>
    m.provider === saved.name ? { ...m, provider: renamed.name } : m,
  );
  assert.equal(config.tryUpdate({ transcriptions }).ok, false);
  assert.equal(config.tryUpdate({ providers: init.providers }).ok, false);
  assert.equal(
    config.tryUpdate({
      transcriptions: disk.transcriptions.map((m: object) => ({
        ...m,
        default: true,
      })),
    }).ok,
    false,
  );
  const runtime = runtimeModel(config.defaultTranscription, config);
  assert.equal(runtime.options.apiKey, "fixture");
  assert.equal(runtime.options.baseURL, saved.options.baseURL);
  assert.throws(() =>
    resolveTranscription(
      {
        ...models[1]!,
        options: { ...p.options, baseURL: "https://different.example" },
      },
      providers,
    ),
  );
  assert.equal(
    forProvider({ name: "Saved", provider: "google", options: {} }).kind,
    "gemini",
  );
  const overlay = join(home, "overlay.json");
  await writeFile(overlay, JSON.stringify({ transcriptions }));
  assert.throws(() => new Config(path, { overlayPaths: [overlay] }));
});

test("custom models and provider destinations are validated before starting capture", () => {
  const draft = selectOption(newTranscription("local"), "model", "custom");
  draft.options.modelDir = tmpdir();
  const models = saveTranscription([], draft);
  assert.equal(resolveTranscription(models[0]!, []).options.modelDir, tmpdir());
  assert.throws(() => saveTranscription(models, draft));
  for (const baseURL of [
    "http://example.org",
    "https://secret@example.org",
    "https://example.org?key=secret",
    "invalid",
  ]) {
    assert.throws(() =>
      forProvider({ name: "Proxy", provider: "openai", options: { baseURL } }),
    );
  }
});

test("direct transcription uses apiKey and rejects unsupported credential fields", () => {
  for (const provider of ["openai", "deepgram"] as const) {
    const [model] = saveTranscription([], newTranscription(provider));
    assert.equal(model!.options.apiKey, "${secret:" + provider + ":api-key}");
    assert.throws(
      () =>
        resolveTranscription(
          {
            ...model!,
            options: { ...model!.options, secret: "service:key" },
          },
          [],
        ),
      /Unsupported transcription option/,
    );
  }
});

test("named openai gateways never inherit the direct OpenAI API key", () => {
  const saved = {
    name: "openai",
    provider: "openai",
    options: { baseURL: "https://gateway.example/v1" },
  };
  const gateway = forProvider(saved);
  const [direct] = saveTranscription([], newTranscription("openai"));
  const [proxy] = saveTranscription([], gateway);
  assert.equal(resolveTranscription(direct!, [saved]).kind, "openai");
  assert.equal(resolveTranscription(proxy!, [saved]).kind, "litellm");
  assert.equal(resolveTranscription(proxy!, [saved]).options.apiKey, undefined);
});

test("voice configuration examples match the defaults and parse in global config", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-voice-docs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = new Config(join(dir, "config.json"));
  const guide = await readFile(
    new URL(
      "../src/core/skills/built-in/hooman-config/voice.md",
      import.meta.url,
    ),
    "utf8",
  );
  const examples = Array.from(guide.matchAll(/```json\s+([\s\S]+?)```/g), (m) =>
    JSON.parse(m[1]!),
  );
  assert.equal(examples.length, 4);
  assert.deepEqual(examples[0].transcriptions, config.transcriptions);
  assert.deepEqual(config.voice, {
    readback: true,
    foreground: true,
    screenshot: true,
  });
  assert.deepEqual(examples[0].voice, config.voice);
  const disabled = { readback: false, foreground: false, screenshot: false };
  config.update({ voice: disabled });
  assert.deepEqual(config.voice, disabled);
  config.update({
    providers: [
      ...config.providers,
      {
        name: "OpenAI",
        provider: LlmProvider.OpenAI,
        options: { apiKey: "fixture" },
      },
      {
        name: "LiteLLM OpenAI",
        provider: LlmProvider.OpenAI,
        options: {
          baseURL: "https://example.org/v1",
          apiKey: "fixture",
          api: "chat",
        },
      },
    ],
  });
  for (const example of examples) {
    config.update(example);
    if (example.voice?.tts)
      assert.deepEqual(config.voice.tts, example.voice.tts);
  }
});
