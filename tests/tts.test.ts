import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setImmediate as tick } from "node:timers/promises";
import { Config } from "../src/core/config.js";
import { configJsonPath } from "../src/core/utils/paths.js";
import { NamedProviderConfigSchema } from "../src/core/models/types.js";
import { VoiceOptionsSchema } from "../src/core/voice/types.js";
import { SpeechOutput } from "../src/core/voice/audio/output.js";
import { CloudPlayer, audioFrames } from "../src/core/tts/cloud.js";
import { NativePlayer } from "../src/core/tts/native.js";
import { createPlayer, synthesizer } from "../src/core/tts/index.js";
import {
  resolveTts,
  editTts,
  ttsFields,
  TtsSchema,
  ttsChoices,
  validateTts,
} from "../src/core/tts/settings.js";

async function collect(source: AsyncIterable<Uint8Array>) {
  const chunks: Uint8Array[] = [];
  for await (const chunk of source) chunks.push(chunk);
  return chunks;
}

test("existing voice settings stay local, new configurations stream by default", () => {
  const legacy = VoiceOptionsSchema.parse({ speechMode: "progress" });
  assert.ok(createPlayer(legacy.tts, []) instanceof NativePlayer);
  assert.deepEqual(TtsSchema.parse({}), {
    provider: "native",
    streaming: true,
  });
  assert.equal(resolveTts().model, "system");
  const eleven = TtsSchema.parse({
    provider: "elevenlabs",
    speed: 1.1,
    stability: 0,
    streaming: false,
  });
  assert.equal(resolveTts(eleven).secret, "elevenlabs:api-key");
  assert.equal(
    ttsFields(eleven).find((f) => f.key === "stability")?.value,
    "0",
  );
  assert.equal(resolveTts(eleven).streaming, false);
  for (const v of [
    { provider: "native", model: "remote" },
    { provider: "elevenlabs", speed: 1.25 },
    { provider: "gemini", speed: 1 },
    { provider: "openai", model: "tts-1", instructions: "calm" },
    { provider: "elevenlabs", apiKey: "raw" },
    { provider: "google", stability: 0.4 },
    { provider: "native", voice: "bad\nname" },
  ])
    assert.throws(() => TtsSchema.parse(v));
  const t = TtsSchema.parse({ provider: "openai", instructions: "calm" });
  assert.equal(
    editTts(
      t,
      ttsFields(t).find((f) => f.key === "model")!,
      "tts-1",
    ).instructions,
    undefined,
  );
});

test("only compatible saved connections can receive speech", () => {
  const providers = [
    {
      name: "proxy",
      provider: "openai",
      options: { baseURL: "https://example.org" },
    },
    { name: "direct", provider: "openai", options: {} },
    { name: "cloud", provider: "google", options: { auth: "adc" } },
    { name: "studio", provider: "google", options: { auth: "apiKey" } },
    {
      name: "unsafe",
      provider: "openai",
      options: { baseURL: "http://example.org" },
    },
  ];
  assert.deepEqual(
    ttsChoices(providers).map((c) => c.provider),
    ["native", "elevenlabs", "litellm", "openai", "google", "gemini", "gemini"],
  );
  for (const [provider, connection] of [
    ["google", "studio"],
    ["litellm", "unsafe"],
    ["openai", "proxy"],
    ["native", "direct"],
    ["gemini", "missing"],
  ])
    assert.throws(() =>
      validateTts(TtsSchema.parse({ provider, connection }), providers),
    );
});

test("streaming plays immediately, buffered audio waits and truncated audio fails", async () => {
  async function* source() {
    yield Buffer.of(1);
    yield Buffer.of(2, 3, 4);
  }
  assert.deepEqual(await collect(audioFrames(source(), true)), [
    Buffer.of(1),
    Buffer.of(2, 3, 4),
  ]);
  assert.deepEqual(await collect(audioFrames(source(), false)), [
    Buffer.of(1, 2, 3, 4),
  ]);
  for (const invalid of [Buffer.alloc(0), Buffer.of(1)])
    await assert.rejects(
      collect(
        audioFrames(
          (async function* () {
            yield invalid;
          })(),
          false,
        ),
      ),
    );
});

test("interruption aborts synthesis and ignores late playback completion", async () => {
  let signal: AbortSignal | undefined;
  const played: string[] = [];
  const resume = Promise.withResolvers<void>();
  const player = new CloudPlayer(
    async function* (_text, s) {
      signal = s;
      yield Buffer.alloc(2);
      await resume.promise;
    },
    true,
    async (frames) => {
      for await (const frame of frames) played.push(String(frame.length));
    },
  );
  const speech = new SpeechOutput(player);
  speech.speak("https://example.org", assert.fail);
  assert.equal(signal, undefined);
  let callbacks = 0;
  speech.speak("こんにちは", assert.fail, () => callbacks++);
  await tick();
  assert.deepEqual(played, ["2"]);
  speech.interrupt();
  resume.resolve();
  await tick();
  assert.equal((signal as AbortSignal | undefined)?.aborted, true);
  assert.equal(callbacks, 1);
});

test("LiteLLM uses the saved gateway, sends PCM options and blocks redirects without retry", async (t) => {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url!);
    assert.equal(req.headers.authorization, "Bearer fixture");
    let body = "";
    for await (const chunk of req) body += chunk;
    assert.deepEqual(JSON.parse(body), {
      input: "नमस्ते",
      model: "deployment",
      voice: "nova",
      speed: 1.2,
      response_format: "pcm",
    });
    if (requests.length === 1) {
      res.writeHead(200, { "Content-Type": "audio/pcm" });
      res.end(Buffer.of(1, 2));
    } else {
      res.writeHead(307, { Location: "/other" });
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const a = server.address();
  assert.ok(a && typeof a !== "string");
  const saved = NamedProviderConfigSchema.parse({
    name: "gateway",
    provider: "openai",
    options: {
      baseURL: "http://127.0.0.1:" + a.port + "/v1/",
      apiKey: "fixture",
    },
  });
  const run = synthesizer(
    TtsSchema.parse({
      provider: "litellm",
      connection: "gateway",
      model: "deployment",
      voice: "nova",
      speed: 1.2,
    }),
    [saved],
  );
  const invoke = () => collect(run("नमस्ते", AbortSignal.timeout(5000)));
  assert.deepEqual(Buffer.concat(await invoke()), Buffer.of(1, 2));
  await assert.rejects(invoke);
  assert.deepEqual(requests, ["/v1/audio/speech", "/v1/audio/speech"]);
});

test(
  "live speech returns PCM without playing audio",
  { skip: !process.env.HOOMAN_TTS_TEST_PROVIDER },
  async () => {
    const config = new Config(configJsonPath());
    const t = TtsSchema.parse({
      provider: process.env.HOOMAN_TTS_TEST_PROVIDER,
      connection: process.env.HOOMAN_TTS_TEST_CONNECTION,
      model: process.env.HOOMAN_TTS_TEST_MODEL,
      streaming: process.env.HOOMAN_TTS_TEST_STREAMING !== "false",
    });
    const run = synthesizer(t, config.providers);
    const frames = await collect(
      audioFrames(run("Hello.", AbortSignal.timeout(30000)), t.streaming),
    );
    assert.ok(Buffer.concat(frames).length > 2000);
  },
);
