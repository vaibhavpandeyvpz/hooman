import test from "node:test";
import type { GoogleGenAI, LiveConnectParameters } from "@google/genai";
import { geminiLive } from "../src/core/tts/realtime/gemini.js";
import { selectTransport } from "../src/core/tts/transport.js";
import { WebSocketServer } from "ws";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setImmediate as tick } from "node:timers/promises";
import { Config } from "../src/core/config.js";
import { configJsonPath } from "../src/core/utils/paths.js";
import { NamedProviderConfigSchema } from "../src/core/models/types.js";
import { VoiceOptionsSchema } from "../src/core/voice/types.js";
import { SpeechOutput } from "../src/core/voice/audio/output.js";
import { PcmPlayer, audioFrames } from "../src/core/tts/playback/player.js";
import { NativePlayer } from "../src/core/tts/playback/native.js";
import { createPlayer, synthesizer } from "../src/core/tts/index.js";
import {
  resolveTts,
  editTts,
  setSpeechTransport,
  changeSpeechProvider,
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

test("audio.cpp streams Pocket TTS by default and native remains selectable", () => {
  const legacy = VoiceOptionsSchema.parse({ speechMode: "progress" });
  assert.ok(createPlayer(legacy.tts, []) instanceof PcmPlayer);
  assert.ok(
    createPlayer(TtsSchema.parse({ provider: "native" }), []) instanceof
      NativePlayer,
  );
  assert.deepEqual(TtsSchema.parse({}), {
    provider: "audio-cpp",
    streaming: true,
  });
  assert.equal(
    resolveTts().model,
    "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
  );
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
    { provider: "elevenlabs", transport: "auto" },
    { provider: "openai", transport: "realtime", speed: 1 },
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
    "calm",
  );
});

test("only compatible saved connections can receive speech", () => {
  const providers = [
    {
      name: "custom",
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
    [
      "audio-cpp",
      "native",
      "elevenlabs",
      "litellm",
      "openai",
      "google",
      "gemini",
      "gemini",
    ],
  );
  for (const [provider, connection] of [
    ["google", "studio"],
    ["litellm", "unsafe"],
    ["openai", "custom"],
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
  const player = new PcmPlayer(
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

test("editors default to Auto on compatible providers and preserve only streaming on switch", () => {
  const before = TtsSchema.parse({
    provider: "openai",
    transport: "realtime",
    model: "custom",
    voice: "example",
    streaming: false,
  });
  for (const provider of ["openai", "litellm", "gemini"] as const) {
    assert.equal(resolveTts(TtsSchema.parse({ provider })).transport, "auto");
    const next = changeSpeechProvider(before, {
      provider,
      connection: "Example",
    });
    assert.deepEqual(next, {
      provider,
      connection: "Example",
      transport: "auto",
      streaming: false,
    });
  }
  for (const provider of ["google", "elevenlabs", "native"] as const) {
    assert.equal(
      changeSpeechProvider(before, { provider }).transport,
      undefined,
    );
  }
});

test("transport selection is independent of the model and streaming", () => {
  for (const provider of ["openai", "litellm", "gemini"]) {
    const t = TtsSchema.parse({
      provider,
      model: "custom",
      streaming: false,
      instructions: "calm",
    });
    const live = setSpeechTransport(t, "realtime");
    assert.equal(live.streaming, false);
    assert.ok(!ttsFields(live).some((f) => f.key === "speed"));
    assert.equal(
      editTts(
        live,
        ttsFields(live).find((f) => f.key === "model")!,
        "tts-1",
      ).transport,
      "realtime",
    );
  }
  const speech = TtsSchema.parse({
    provider: "litellm",
    model: "speech-alias",
    transport: "speech",
    speed: 1.2,
  });
  assert.equal(resolveTts(speech).speed, 1.2);
  assert.equal(setSpeechTransport(speech, "realtime").speed, undefined);
});

test("Auto remembers a successful route and never resends partial audio or retries transient failures", async () => {
  const signal = AbortSignal.timeout(5000);
  let attempts = 0,
    calls = 0;
  async function* live() {
    calls++;
    yield Buffer.of(1, 2);
  }
  const failure = (status: number, message = "error", partial = false) =>
    async function* () {
      attempts++;
      if (partial) yield Buffer.of(3, 4);
      throw Object.assign(Error(message), { status });
    };
  const auto = selectTransport(undefined, failure(404), live);
  for (const line of ["one", "two"])
    assert.deepEqual(await collect(auto(line, signal)), [Buffer.of(1, 2)]);
  assert.equal(attempts, 1);
  await collect(
    selectTransport(
      "auto",
      failure(400, "not supported in the streamGenerateContent API"),
      live,
    )("test", signal),
  );
  await collect(
    selectTransport("realtime", failure(400), live)("test", signal),
  );
  assert.equal(attempts, 2);
  for (const status of [400, 401, 403, 429, 500])
    await assert.rejects(
      collect(selectTransport("auto", failure(status), live)("test", signal)),
    );
  await assert.rejects(
    collect(selectTransport("speech", failure(404), live)("test", signal)),
  );
  await assert.rejects(
    collect(
      selectTransport(
        "auto",
        failure(404, "error", true),
        live,
      )("test", signal),
    ),
  );
  assert.equal(calls, 4);
});

test("Gemini Live forwards the exact alias, streams PCM and closes the session", async () => {
  let closed = false;
  const client = {
    live: {
      async connect({ model, config, callbacks }: LiveConnectParameters) {
        assert.equal(model, "any-deployment");
        assert.deepEqual(config?.responseModalities, ["AUDIO"]);
        return {
          sendClientContent() {
            callbacks.onmessage({
              serverContent: {
                modelTurn: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: "audio/pcm;rate=24000",
                        data: "AQI=",
                      },
                    },
                  ],
                },
                turnComplete: true,
              },
            } as Parameters<typeof callbacks.onmessage>[0]);
          },
          close() {
            closed = true;
          },
        };
      },
    },
  } as unknown as GoogleGenAI;
  const run = geminiLive(
    resolveTts(
      TtsSchema.parse({
        provider: "gemini",
        transport: "realtime",
        model: "any-deployment",
      }),
    ),
    client,
  );
  assert.deepEqual(await collect(run("test", AbortSignal.timeout(2000))), [
    Buffer.of(1, 2),
  ]);
  assert.ok(closed);
});
test("realtime speech streams isolated lines and closes on interruption or failure", async (t) => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  t.after(() => {
    for (const client of server.clients) client.terminate();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const saved = NamedProviderConfigSchema.parse({
    name: "gateway",
    provider: "openai",
    options: {
      baseURL: "http://127.0.0.1:" + address.port + "/v1/",
      apiKey: "fixture",
      headers: { "X-Test": "test" },
    },
  });
  const run = synthesizer(
    TtsSchema.parse({
      provider: "litellm",
      connection: "gateway",
      model: "custom",
      voice: "Kore",
      transport: "realtime",
      instructions: "Softly",
    }),
    [saved],
  );
  let count = 0;
  const interrupted = Promise.withResolvers<void>();
  server.on("connection", (socket, req) => {
    assert.equal(req.url, "/v1/realtime?model=custom");
    assert.equal(req.headers.authorization, "Bearer fixture");
    assert.equal(req.headers["x-test"], "test");
    const line = ++count;
    const send = (event: object) => socket.send(JSON.stringify(event));
    const types: string[] = [];
    socket.on("message", (data) => {
      const event = JSON.parse(data.toString());
      types.push(event.type);
      if (event.type === "session.update") {
        assert.equal(event.session.audio.output.voice, "Kore");
        assert.match(event.session.instructions, /Softly/);
        assert.match(event.session.instructions, /exactly once/);
      }
      if (event.type === "conversation.item.create")
        assert.ok(event.item.content[0].text.endsWith("Hello " + line));
      if (event.type !== "response.create") return;
      assert.deepEqual(types, [
        "session.update",
        "conversation.item.create",
        "response.create",
      ]);
      send({ type: "response.output_audio.delta", delta: "AQI=" });
      if (line === 1) {
        send({ type: "response.audio.delta", delta: "AwQ=" });
        send({ type: "response.done", response: { status: "completed" } });
      } else if (line === 2) socket.once("close", () => interrupted.resolve());
      else if (line === 3) socket.close();
      else send({ type: "response.done", response: { status: "failed" } });
    });
    send({ type: "session.created" });
  });
  const signal = AbortSignal.timeout(10000);
  assert.deepEqual(await collect(run("Hello 1", signal)), [
    Buffer.of(1, 2),
    Buffer.of(3, 4),
  ]);
  const controller = new AbortController();
  const stream = run("Hello 2", AbortSignal.any([controller.signal, signal]))[
    Symbol.asyncIterator
  ]();
  assert.deepEqual((await stream.next()).value, Buffer.of(1, 2));
  const pending = stream.next();
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await interrupted.promise;
  await assert.rejects(collect(run("Hello 3", signal)), /disconnected/);
  await assert.rejects(collect(run("Hello 4", signal)), /Incomplete/);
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
      transport: process.env.HOOMAN_TTS_TEST_TRANSPORT,
      streaming: process.env.HOOMAN_TTS_TEST_STREAMING !== "false",
    });
    const run = synthesizer(t, config.providers);
    const frames = await collect(
      audioFrames(run("Hello.", AbortSignal.timeout(30000)), t.streaming),
    );
    assert.ok(Buffer.concat(frames).length > 2000);
  },
);
