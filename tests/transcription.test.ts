import type { Emit } from "../src/core/transcription/types.js";
import type { InvokeModelWithBidirectionalStreamCommand } from "@aws-sdk/client-bedrock-runtime";
import {
  newTranscription,
  type ResolvedTranscription,
} from "../src/core/transcription/settings.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { createTranscription } from "../src/core/transcription/index.js";
import { forProvider } from "../src/core/transcription/config.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { v2 } from "@google-cloud/speech";
import { PassThrough } from "node:stream";

const connect = (
  model: ResolvedTranscription,
  emit: Emit,
  signal: AbortSignal,
  fail: (e: Error) => void,
) => createTranscription(model, { emit, signal, fail });

test("Google streams one utterance, joins finalized segments and replaces interim results", async (t) => {
  const s = new PassThrough({ objectMode: true });
  const requests: unknown[] = [];
  t.mock.method(v2.SpeechClient.prototype, "initialize", async () => ({}));
  t.mock.method(v2.SpeechClient.prototype, "close", async () => {});
  t.mock.method(v2.SpeechClient.prototype, "_streamingRecognize", () => s);
  s.on("data", (d) => requests.push(d));
  const p = newTranscription("google-cloud");
  p.options.project = "test";
  const dir = await mkdtemp(join(tmpdir(), "speech-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  p.options.credentialsFile = join(dir, "fixture.json");
  await writeFile(
    p.options.credentialsFile,
    JSON.stringify({
      type: "service_account",
      client_email: "test@example.org",
      private_key: "fixture",
    }),
  );
  const captions: string[] = [];
  const e = await connect(
    p,
    (_, s) => captions.push(s),
    new AbortController().signal,
    assert.fail,
  );
  e.send(new Int16Array(320));
  for (const [text, isFinal] of [
    ["one", true],
    ["too", false],
    ["two", true],
  ])
    s.write({ results: [{ isFinal, alternatives: [{ transcript: text }] }] });
  assert.equal(await e.commit(), "one two");
  assert.ok(captions.includes("one too"));
  assert.ok(requests.length >= 5);
  e.stop();
});

test("OpenAI file mode uploads PCM WAV and never follows redirects", async (t) => {
  let redirect = false;
  let data = Buffer.alloc(0);
  const server = createServer((req, res) => {
    assert.equal(req.url, "/v1/audio/transcriptions");
    assert.ok(!req.headers.authorization, "Unexpected authorization header");
    assert.equal(req.headers["x-endpoint"], "fixture");
    if (redirect) {
      res.writeHead(307, { Location: "/wrong" });
      return res.end();
    }
    req.on("data", (d) => {
      data = Buffer.concat([data, d]);
    });
    req.on("end", () => {
      res.end(JSON.stringify({ text: "hello" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
  });
  const p = forProvider({
    name: "test endpoint",
    provider: "openai",
    options: { baseURL: "http://127.0.0.1" },
  });
  p.headers = { "x-endpoint": "fixture" };
  p.options.transport = "file";
  p.options.model = "whisper";
  p.options.baseURL =
    "http://127.0.0.1:" + (server.address() as { port: number }).port + "/v1";
  const e = await connect(
    p,
    () => {},
    new AbortController().signal,
    assert.fail,
  );
  e.send(new Int16Array(320));
  assert.equal(await e.commit(), "hello");
  assert.ok(data.includes("RIFF"));
  assert.ok(data.includes("whisper"));
  redirect = true;
  e.send(new Int16Array(320));
  await assert.rejects(e.commit(), /failed/);
  e.stop();
});

test(
  "Realtime connection streams PCM24, commits explicitly and ignores stale completions",
  { timeout: 4000 },
  async (t) => {
    const ws = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((resolve) => ws.once("listening", resolve));
    t.after(() => {
      ws.close();
    });
    ws.on("connection", (socket, req) => {
      assert.match(req.url!, /intent=transcription/);
      assert.match(req.url!, /model=test/);
      socket.on("message", (raw) => {
        const msg = JSON.parse(raw.toString());
        const send = (e: unknown) => socket.send(JSON.stringify(e));
        if (msg.type === "session.update") {
          assert.equal(msg.session.audio.input.turn_detection, null);
          send({ type: "session.updated" });
        }
        if (msg.type === "input_audio_buffer.append") {
          assert.equal(Buffer.from(msg.audio, "base64").length, 960);
          send({
            type: "conversation.item.input_audio_transcription.delta",
            item_id: "a",
            delta: "hi",
          });
        }
        if (msg.type === "input_audio_buffer.commit") {
          send({ type: "input_audio_buffer.committed", item_id: "a" });
          for (const item_id of ["old", "a"])
            send({
              type: "conversation.item.input_audio_transcription.completed",
              item_id,
              transcript: item_id,
            });
        }
      });
    });
    const p = forProvider({
      name: "test endpoint",
      provider: "openai",
      options: { baseURL: "http://127.0.0.1" },
    });
    p.options.baseURL =
      "http://127.0.0.1:" + (ws.address() as { port: number }).port;
    p.options.model = "test";
    const parts: string[] = [];
    const e = await connect(
      p,
      (_, s) => parts.push(s),
      new AbortController().signal,
      assert.fail,
    );
    t.after(() => e.stop());
    e.send(new Int16Array(320));
    assert.equal(await e.commit(), "a");
    assert.deepEqual(parts, ["hi"]);
  },
);

test(
  "An arbitrary deployment alias accepts an unacknowledged commit once and ignores a replay",
  { timeout: 4000 },
  async (t) => {
    const ws = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((resolve) => ws.once("listening", resolve));
    t.after(() => {
      ws.close();
    });
    ws.on("connection", (socket) => {
      let turn = 0;
      socket.on("message", (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "session.update")
          socket.send(JSON.stringify({ type: "session.updated" }));
        if (msg.type === "input_audio_buffer.commit") {
          turn++;
          for (let i = 1; i <= turn; i++)
            socket.send(
              JSON.stringify({
                type: "conversation.item.input_audio_transcription.completed",
                item_id: "id" + i,
                transcript: "turn" + i,
              }),
            );
        }
      });
    });
    const p = forProvider({
      name: "test endpoint",
      provider: "openai",
      options: { baseURL: "http://127.0.0.1" },
    });
    p.options.baseURL =
      "http://127.0.0.1:" + (ws.address() as { port: number }).port;
    p.options.model = "custom-live-alias";
    const e = await connect(
      p,
      () => {},
      new AbortController().signal,
      assert.fail,
    );
    t.after(() => e.stop());
    for (const text of ["turn1", "turn2"]) {
      e.send(new Int16Array(320));
      assert.equal(await e.commit(), text);
    }
  },
);

test("OpenAI fails before connection without configured credentials", async () => {
  const p = forProvider({ name: "Direct", provider: "openai", options: {} });
  await assert.rejects(
    connect(p, () => {}, new AbortController().signal, assert.fail),
    /API key/,
  );
});

test("Gemini Live uses explicit utterance boundaries and discards interim text", async (t) => {
  const { GoogleGenAI, LiveServerMessage } = await import("@google/genai");
  const live = new GoogleGenAI({ apiKey: "fixture" }).live;
  const inputs: string[] = [],
    captions: string[] = [];
  let closed = false;
  t.mock.method(
    Object.getPrototypeOf(live),
    "connect",
    async ({ config, callbacks }: Parameters<typeof live.connect>[0]) => {
      assert.equal(
        config?.realtimeInputConfig?.automaticActivityDetection?.disabled,
        true,
      );
      return {
        sendRealtimeInput(input: Record<string, unknown>) {
          inputs.push(Object.keys(input)[0]!);
          if (input.activityEnd) {
            callbacks.onmessage(
              Object.assign(new LiveServerMessage(), {
                serverContent: { interimInputTranscription: { text: "はい" } },
              }),
            );
            callbacks.onmessage(
              Object.assign(new LiveServerMessage(), {
                serverContent: {
                  inputTranscription: { text: "おはよう" },
                  turnComplete: true,
                },
              }),
            );
          }
        },
        close() {
          closed = true;
        },
      };
    },
  );
  const model = newTranscription("gemini");
  await assert.rejects(
    connect(model, () => {}, new AbortController().signal, assert.fail),
    /API key/,
  );
  model.options.apiKey = "fixture";
  const engine = await connect(
    model,
    (_, s) => captions.push(s),
    new AbortController().signal,
    assert.fail,
  );
  for (let i = 0; i < 2; i++) {
    engine.send(new Int16Array(320));
    assert.equal(await engine.commit(), "おはよう");
  }
  engine.stop();
  assert.equal(closed, true);
  assert.deepEqual(inputs, [
    "activityStart",
    "audio",
    "activityEnd",
    "activityStart",
    "audio",
    "activityEnd",
  ]);
  assert.deepEqual(captions, ["はい", "おはよう", "はい", "おはよう"]);
});

test("Deepgram resolves a vault name, joins confirmed segments and flushes once", async (t) => {
  const { DeepgramClient } = await import("@deepgram/sdk");
  const { secrets } = await import("../src/core/secrets/index.js");
  const { EventEmitter } = await import("node:events");
  const key = Buffer.from("fixture");
  t.mock.method(secrets, "get", async (service: string, name: string) => {
    assert.deepEqual([service, name], ["deepgram", "api-key"]);
    return key;
  });
  const socket = new EventEmitter();
  const result = (
    transcript: string,
    is_final: boolean,
    from_finalize = false,
  ) =>
    socket.emit("message", {
      type: "Results",
      channel: { alternatives: [{ transcript }] },
      is_final,
      from_finalize,
      start: 0,
      duration: 0.01,
    });
  const client = new DeepgramClient({ apiKey: "fixture" });
  let closed = false;
  t.mock.method(
    Object.getPrototypeOf(client.listen.v1),
    "connect",
    async (opts: { model: string; language: string }) => {
      assert.equal(opts.model, "nova-3");
      assert.equal(opts.language, "multi");
      return Object.assign(socket, {
        connect() {},
        async waitForOpen() {},
        sendMedia() {},
        sendFinalize() {
          result("mundo", true, true);
        },
        close() {
          closed = true;
        },
      });
    },
  );
  const p = newTranscription("deepgram");
  const captions: string[] = [];
  const session = await connect(
    p,
    (_, s) => captions.push(s),
    new AbortController().signal,
    assert.fail,
  );
  assert.equal(p.options.apiKey, "${secret:deepgram:api-key}");
  assert.equal(
    key.every((x) => x === 0),
    true,
  );
  session.send(new Int16Array(320));
  result("hola", true);
  result("mun", false);
  assert.equal(await session.commit(), "hola mundo");
  assert.deepEqual(captions, ["hola", "hola mun", "hola mundo"]);
  session.stop();
  assert.equal(closed, true);
});

test("Nova 2.5 Sonic sends streaming PCM and only returns user transcripts", async (t) => {
  const { BedrockRuntimeClient } =
    await import("@aws-sdk/client-bedrock-runtime");
  const requests: string[] = [];
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async ({ input }: InvokeModelWithBidirectionalStreamCommand) => {
      assert.equal(input.modelId, "amazon.nova-2-5-sonic");
      const packet = (event: object) => ({
        chunk: { bytes: Buffer.from(JSON.stringify({ event })) },
      });
      return {
        body: (async function* () {
          assert.ok(input.body);
          for await (const chunk of input.body) {
            assert.ok(chunk.chunk?.bytes);
            const { event } = JSON.parse(
              Buffer.from(chunk.chunk.bytes).toString(),
            );
            requests.push(Object.keys(event)[0]!);
            if (!event.audioInput) continue;
            assert.equal(
              Buffer.from(event.audioInput.content, "base64").length,
              640,
            );
            yield packet({
              contentStart: {
                type: "TEXT",
                role: "USER",
                additionalModelFields: '{"generationStage":"FINAL"}',
              },
            });
            yield packet({ textOutput: { role: "USER", content: "öffne" } });
            yield packet({ textOutput: { role: "USER", content: "Notepad" } });
            yield packet({ contentEnd: { stopReason: "PARTIAL_TURN" } });
            yield packet({ contentStart: { type: "TEXT", role: "ASSISTANT" } });
            yield packet({
              textOutput: { role: "ASSISTANT", content: "ignore" },
            });
            return;
          }
        })(),
      };
    },
  );
  const p = forProvider({ name: "Amazon", provider: "bedrock", options: {} });
  const captions: string[] = [];
  const signal = new AbortController().signal;
  await assert.rejects(
    connect(p, () => {}, signal, assert.fail),
    /credentials/,
  );
  p.options.apiKey = "fixture";
  await assert.rejects(
    connect(p, () => {}, signal, assert.fail),
    /credentials/,
  );
  delete p.options.apiKey;
  p.options.accessKeyId = "test";
  p.options.secretAccessKey = "fixture";
  const session = await connect(
    p,
    (_, s) => captions.push(s),
    signal,
    assert.fail,
  );
  for (let i = 0; i < 2; i++) {
    session.send(new Int16Array(320));
    assert.equal(await session.commit(), "öffne Notepad");
  }
  session.stop();
  assert.deepEqual(captions, [
    "öffne",
    "öffne Notepad",
    "öffne",
    "öffne Notepad",
  ]);
  assert.deepEqual(requests.slice(0, 4), [
    "sessionStart",
    "promptStart",
    "contentStart",
    "audioInput",
  ]);
});
