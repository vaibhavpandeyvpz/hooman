import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import {
  parseAudioModel,
  voiceFilePath,
} from "../src/core/audio-cpp/settings.js";
import wavefile from "wavefile";
import { ChatTurnSteeringController } from "../src/core/agent/turn-steering.js";
import { VoiceController } from "../src/core/voice/controller.js";
import { defaultTranscriptions } from "../src/core/transcription/config.js";
import { createTranscription } from "../src/core/transcription/index.js";
import { newTranscription } from "../src/core/transcription/settings.js";
import { speechProviders, synthesizer } from "../src/core/tts/index.js";
import {
  defaultTts,
  editTts,
  resolveTts,
  ttsFields,
  TtsSchema,
} from "../src/core/tts/settings.js";
import { subscribeModelDownloadProgress } from "../src/core/utils/download-progress.js";

test("audio.cpp accepts arbitrary model files and voice IDs and isolates starter defaults", () => {
  const pocket = defaultTts();
  const field = ttsFields(pocket).find((f) => f.key === "model")!;
  const custom = editTts(pocket, field, "my-org/other-tts/custom.gguf");
  assert.equal(resolveTts(custom).voice, "");
  assert.equal(resolveTts(custom).voiceFile, undefined);
  const voice = resolveTts(
    TtsSchema.parse({
      ...custom,
      voice: "custom_23",
      language: "fr",
      family: "demo",
    }),
  );
  assert.equal(voice.voice, "custom_23");
  assert.equal(voice.language, "fr");
  assert.equal(resolveTts(editTts(custom, field, pocket.model!)).voice, "alba");
  assert.equal(
    voiceFilePath("embeddings/{voice}.safetensors", "other_voice"),
    "embeddings/other_voice.safetensors",
  );
  assert.deepEqual(
    parseAudioModel(
      "https://huggingface.co/another/repo/blob/main/path/to/file.gguf",
    ),
    parseAudioModel("hf:another/repo@main/path/to/file.gguf"),
  );
  assert.equal(parseAudioModel("/data/local.gguf").kind, "local");
  assert.equal(parseAudioModel("D:/custom.gguf").kind, "local");
  for (const invalid of [
    "owner/repo/../../secret",
    "foo/bar/x/../y",
    "https://example.com/file.gguf",
    "foo/bar/",
    "owner/repo/bad\\path",
  ])
    assert.throws(() => parseAudioModel(invalid));
  for (const bad of [
    { model: "../bad" },
    { voice: "../bad" },
    { voiceFile: "../file.safetensors" },
    { device: "gpu" },
    { threads: 0 },
    { threads: 2.5 },
    { threads: 65 },
    { speed: 5 },
    { transport: "auto" },
  ])
    assert.throws(() => TtsSchema.parse({ ...pocket, ...bad }));
  assert.throws(() => TtsSchema.parse({ provider: "native", device: "cpu" }));
});

test("voice waits for speech preparation, cancels on stop and skips it in test or muted mode", async (t) => {
  let signal: AbortSignal | undefined;
  let captures = 0;
  const ready = Promise.withResolvers<void>();
  const prepare = t.mock.fn(async (s: AbortSignal) => {
    signal = s;
    await ready.promise;
  });
  t.mock.method(speechProviders["audio-cpp"], "create", () => ({
    prepare,
    play: assert.fail,
    interrupt() {},
    stop() {},
  }));
  let readback = true;
  const controller = new VoiceController(
    {
      start() {
        captures++;
      },
      pause() {},
      dispose() {},
    },
    () => ({
      providers: [],
      defaultTranscription: defaultTranscriptions()[0]!,
      voice: { readback, foreground: false, screenshot: false },
    }),
  );
  t.after(() => controller.dispose());
  const start = (test = false) =>
    controller.start({
      owner: "test",
      steering: new ChatTurnSteeringController(),
      test,
      running: () => false,
      cancel: assert.fail,
      notify: (e) => assert.notEqual(e.type, "error"),
    });
  start();
  assert.equal(captures, 0);
  controller.stop();
  assert.ok(signal?.aborted);
  ready.resolve();
  await tick();
  assert.equal(captures, 0);
  start(true);
  controller.stop();
  readback = false;
  start();
  controller.stop();
  assert.equal(captures, 2);
  assert.equal(prepare.mock.callCount(), 1);
  readback = true;
  start();
  await tick();
  assert.equal(captures, 3);
});

test(
  "audio.cpp synthesizes and recognizes two turns from cache without opening audio devices",
  { skip: process.env.HOOMAN_AUDIO_CPP_TEST !== "1", timeout: 300000 },
  async (t) => {
    const controller = new AbortController();
    const signal = controller.signal;
    const run = synthesizer(defaultTts(), []);
    t.after(async () => {
      controller.abort();
      await run.close?.();
    });
    await run.prepare!(signal, () => {});
    const open = () =>
      createTranscription(newTranscription("audio-cpp"), {
        signal,
        emit: () => {},
        fail: (error) => controller.abort(error),
      });
    const stt = await open();
    t.after(() => stt.stop());
    // Breaking a streaming reply must leave the next utterance usable.
    for await (const chunk of run(
      "Stop this sentence before it finishes.",
      signal,
    )) {
      assert.ok(chunk.length);
      break;
    }
    for (let n = 0; n < 2; n++) {
      const chunks: Uint8Array[] = [];
      for await (const chunk of run(
        "Hello, this is a test of the local speech provider.",
        signal,
      ))
        chunks.push(chunk);
      assert.ok(chunks.length > 1);
      const pcm = Buffer.concat(chunks);
      const wav = new wavefile.WaveFile();
      wav.fromScratch(
        1,
        24000,
        "16",
        new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2),
      );
      wav.toSampleRate(16000);
      const samples = wav.getSamples(true, Int16Array) as Int16Array;
      for (let i = 0; i < samples.length; i += 320)
        stt.send(samples.subarray(i, i + 320));
      assert.match(await stt.commit(), /test/i);
      stt.send(samples.subarray(0, 320));
      await stt.reset?.();
    }
    stt.stop();
    await run.close?.();
    const progress: string[] = [];
    t.after(subscribeModelDownloadProgress((p) => progress.push(p.file)));
    const cached = await open();
    cached.stop();
    await run.prepare!(signal, () => {});
    assert.deepEqual(progress, []);
  },
);
