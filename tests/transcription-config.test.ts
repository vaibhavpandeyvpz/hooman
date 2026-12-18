import {
  providerUses,
  speechFieldHint,
  speechLabel,
  transcriptionLabel,
  sharingOptions,
  voiceSummary,
} from "../src/core/voice/presentation.js";
import { resolveVoiceSettings } from "../src/core/voice/types.js";
import { supportsStreaming } from "../src/core/tts/settings.js";
import { playbackMode } from "../src/core/voice/types.js";
import {
  resolveTts,
  defaults as ttsDefaults,
} from "../src/core/tts/settings.js";
import { decisionModel } from "../src/core/decisions/settings.js";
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
  const invalid: Record<string, string>[] = [
    { threads: "0" },
    { threads: "65" },
    { threads: "2.5" },
    { model: "../bad" },
    { device: "gpu" },
    { device: "" },
    { language: "multi" },
    { model: "custom" },
  ];
  for (const bad of invalid)
    assert.throws(() => localModel({ ...p.options, ...bad }));
});

test("saved transcription models resolve to named provider references without copying credentials or endpoints", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "voice-models-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const path = join(home, "config.json");
  const init = new Config(path);
  const saved = {
    name: "Example endpoint",
    provider: "openai",
    options: {
      baseURL: "https://example.org/v1",
      apiKey: "fixture",
      api: "chat",
    },
  };
  const p = forProvider(saved);
  p.name = "GPT Live Transcribe";
  p.options.model = "caption-deployment";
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
  const renamed = { ...saved, name: "Renamed connection" };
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
      forProvider({
        name: "Renamed connection",
        provider: "openai",
        options: { baseURL },
      }),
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
  const [entry] = saveTranscription([], gateway);
  assert.equal(resolveTranscription(direct!, [saved]).kind, "openai");
  assert.equal(resolveTranscription(entry!, [saved]).kind, "litellm");
  assert.equal(resolveTranscription(entry!, [saved]).options.apiKey, undefined);
});

test("voice configuration examples match the defaults and parse in global config", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-voice-docs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = new Config(join(dir, "config.json"));
  async function snippets(path: string) {
    const content = await readFile(new URL(path, import.meta.url), "utf8");
    assert.ok(content, path);
    return Array.from(
      content.matchAll(/\x60{3}json\s+([\s\S]+?)\x60{3}/g),
      (m) => JSON.parse(m[1]!),
    );
  }
  const skill = await snippets(
    "../src/core/skills/built-in/hooman-config/voice.md",
  );
  const guide = await snippets("../docs/src/content/docs/guides/voice.md");
  // The skill and public guide group settings in different orders.
  assert.equal(guide.length, skill.length);
  assert.deepEqual(new Set(guide), new Set(skill));
  const voice = config.voice;
  const native = resolveTts(voice.tts);
  assert.deepEqual(skill[0].transcriptions, config.transcriptions);
  assert.deepEqual(skill[0].voice, {
    ...voice,
    controls: voice.controls ?? false,
    speechMode: playbackMode(voice),
    tts: {
      provider: native.provider,
      model: native.model,
      streaming: native.streaming,
    },
  });
  assert.equal(voice.decision, undefined);
  const disabled = { readback: false, foreground: false, screenshot: false };
  config.update({ voice: disabled });
  assert.deepEqual(config.voice, disabled);
  config.update({
    providers: [
      ...config.providers,
      {
        name: "Google Cloud",
        provider: LlmProvider.Google,
        options: { auth: "adc", project: "fixture", location: "global" },
      },
      {
        name: "OpenAI",
        provider: LlmProvider.OpenAI,
        options: { apiKey: "fixture" },
      },
      {
        name: "Example endpoint",
        provider: LlmProvider.OpenAI,
        options: {
          baseURL: "https://example.org/v1",
          apiKey: "fixture",
          api: "chat",
        },
      },
    ],
  });
  const seen = new Set<string>();
  for (const example of guide) {
    config.update(example);
    const saved = new Config(join(dir, "config.json"));
    if (example.transcriptions)
      assert.deepEqual(saved.transcriptions, example.transcriptions);
    if (example.voice?.decision)
      assert.deepEqual(saved.voice.decision, example.voice.decision);
    if (example.voice?.tts) {
      assert.deepEqual(saved.voice.tts, example.voice.tts);
      const tts = saved.voice.tts!;
      seen.add(tts.provider);
      const preset = ttsDefaults[tts.provider];
      if (tts.transport === "realtime")
        assert.equal(tts.model, "live-audio-model");
      else if (tts.provider !== "litellm")
        assert.equal(tts.model, preset.model);
      if (tts.provider === "elevenlabs")
        assert.equal(tts.secret, ttsDefaults.elevenlabs.secret);
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(ttsDefaults)));
  for (const path of [
    "../src/core/skills/built-in/hooman-config/voice.md",
    "../docs/src/content/docs/guides/voice.md",
  ]) {
    const text = await readFile(new URL(path, import.meta.url), "utf8");
    for (const provider of config.providers.filter(
      (p) => p.provider === "openai" || p.provider === "google",
    ))
      assert.ok(text.includes(decisionModel(provider)));
    for (const kind of [
      "google-cloud",
      "gemini",
      "bedrock",
      "deepgram",
      "openai",
    ] as const)
      assert.ok(text.includes(newTranscription(kind).options.model!), kind);
  }
});

test("editing an inactive transcription keeps the default unless explicitly activated", () => {
  const initial = saveTranscription(
    defaultTranscriptions(),
    newTranscription("deepgram"),
  );
  const renamed = { ...resolveTranscription(initial[0], []), name: "Offline" };
  const edited = saveTranscription(initial, renamed, initial[0].name);
  assert.deepEqual(
    edited.map((m) => m.default),
    [false, true],
  );
  assert.deepEqual(edited[1], initial[1]);
  const switched = saveTranscription(edited, renamed, renamed.name, true);
  assert.deepEqual(
    switched.map((m) => m.default),
    [true, false],
  );
  const implicit = edited.map((m) => ({ ...m, default: false }));
  assert.equal(
    saveTranscription(implicit, renamed, renamed.name)[0].default,
    true,
  );
});
test("voice settings distinguish saved references from active options", () => {
  const voice = resolveVoiceSettings({
    controls: true,
    foreground: false,
    readback: false,
    decision: { provider: "gateway", model: "route" },
    tts: { provider: "litellm", connection: "gateway", streaming: true },
  });
  assert.deepEqual(providerUses("gateway", [], [], voice), [
    "Voice decisions",
    "Spoken replies",
  ]);
  assert.deepEqual(
    providerUses(
      "openai",
      [],
      saveTranscription([], newTranscription("openai")),
    ),
    [],
  );
  const controls = () =>
    sharingOptions(voice).find((x) => x.key === "controls")!;
  assert.equal(controls().active, false);
  assert.equal(voiceSummary(voice, "Local").playback, "Off");
  voice.foreground = true;
  assert.equal(controls().active, true);
  delete voice.decision;
  assert.equal(controls().active, false);
  assert.equal(voice.controls, true);
  assert.equal(
    supportsStreaming({ provider: "native", streaming: true }),
    false,
  );
  assert.equal(
    supportsStreaming({ provider: "google", streaming: false }),
    true,
  );
  assert.equal(
    supportsStreaming({
      provider: "google",
      model: "new-cloud-voice",
      streaming: true,
    }),
    true,
  );
});

test("speech and transcription present transport-specific choices independently", () => {
  const speech = {
    provider: "litellm",
    connection: "Office",
    streaming: false,
  } as const;
  assert.equal(speechLabel(speech), "Office · Auto");
  assert.match(speechFieldHint(speech, "voice")!, /alloy.*Realtime/);
  const live = { ...speech, transport: "realtime" } as const;
  assert.match(speechFieldHint(live, "model")!, /live model/);
  assert.doesNotMatch(
    speechFieldHint({ ...live, model: "custom" }, "model")!,
    /default/,
  );
  const saved = forProvider({
    name: "Office",
    provider: "openai",
    options: { baseURL: "https://example.com" },
  });
  assert.match(transcriptionLabel(saved), /Office · Live/);
  assert.match(
    transcriptionLabel(selectOption(saved, "transport", "file")),
    /Office · File/,
  );
});
