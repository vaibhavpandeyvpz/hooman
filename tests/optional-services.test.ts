import { speechProviders } from "../src/core/tts/index.js";
import { VoiceController } from "../src/core/voice/controller.js";
import { ChatTurnSteeringController } from "../src/core/agent/turn-steering.js";
import { VoiceSession } from "../src/core/voice/session.js";
import { PcmPlayer } from "../src/core/tts/playback/player.js";
import type { VoiceEvent } from "../src/core/voice/types.js";
import type { AgentResultEvent } from "@strands-agents/sdk";

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { once } from "node:events";
import { Config } from "../src/core/config.js";
import { completeOnboardingConfig } from "../src/core/utils/onboarding-config.js";

async function isolated(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "hooman-minimal-"));
  const file = join(home, "config.json");
  const old = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(async () => {
    if (old === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = old;
    await rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url!);
    if (req.url === "/api/tags") {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ models: [{ name: "fixture:latest" }] }));
    }
    if (req.url === "/v1/audio/transcriptions") {
      for await (const _ of req) {
      }
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ text: "Bonjour" }));
    }
    if (req.url === "/v1/decisions") {
      for await (const _ of req) {
      }
      res.setHeader("content-type", "application/json");
      return res.end(
        JSON.stringify({
          answers: [
            { name: "route", type: "choice", choice: "agent", confidence: 1 },
          ],
        }),
      );
    }
    if (req.url === "/api/chat") {
      let data = "";
      for await (const chunk of req) data += chunk;
      const { model } = JSON.parse(data);
      res.setHeader("content-type", "application/x-ndjson");
      res.end(
        JSON.stringify({
          model,
          message: {
            role: "assistant",
            content: model === "fixture:latest" ? "LOCAL_OK" : "WRONG_MODEL",
          },
          done: true,
          done_reason: "stop",
          eval_count: 2,
          prompt_eval_count: 2,
        }) + "\n",
      );
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const a = server.address();
  assert.ok(a && typeof a !== "string");
  const baseURL = "http://127.0.0.1:" + a.port;
  const config = {
    name: "Hooman",
    providers: [{ name: "local", provider: "ollama", options: { baseURL } }],
    llms: [
      {
        name: "fixture",
        provider: "local",
        options: { model: "fixture:latest" },
      },
    ],
  };
  return { home, file, baseURL, config, requests };
}

test("a cold CLI runs a turn with just one local LLM and no outside requests", async (t) => {
  const { home, file, config, requests } = await isolated(t);
  // Reject outbound fetches in the child before they leave the process.
  const guard = join(home, "guard.mjs");
  await writeFile(
    guard,
    `const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
 const url=new URL(input.url??input);
 if(url.hostname!=="127.0.0.1"){process.stderr.write("OUTBOUND "+url.hostname+"\\n");throw Error("offline")}
 return original(input,init)
 };`,
  );
  const env: NodeJS.ProcessEnv = { HOOMAN_HOME: home };
  for (const k of [
    "SystemRoot",
    "PATH",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "ComSpec",
    "PATHEXT",
  ])
    if (process.env[k]) env[k] = process.env[k];
  const fileUrl = new URL("../src/cli.ts", import.meta.url);
  for (const settings of [
    config,
    {
      ...config,
      voice: {
        decision: { provider: "unused", model: "decision" },
        tts: { provider: "elevenlabs", secret: "unavailable:key" },
      },
      transcriptions: [
        {
          name: "inactive",
          provider: "deepgram",
          options: { apiKey: "\${secret:unavailable:key}" },
        },
      ],
      providers: [
        ...config.providers,
        {
          name: "unused",
          provider: "openai",
          options: { apiKey: "\${secret:unavailable:key}" },
        },
      ],
    },
  ]) {
    const raw = JSON.stringify(settings);
    await writeFile(file, raw);
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        import.meta.resolve("tsx"),
        "--import",
        pathToFileURL(guard).href,
        fileURLToPath(fileUrl),
        "exec",
        "Say hello",
      ],
      { cwd: home, env, timeout: 30000, windowsHide: true },
    );
    assert.match(stdout, /LOCAL_OK/);
    assert.equal(await readFile(file, "utf8"), raw);
    assert.doesNotMatch(stderr, /OUTBOUND/);
  }
  // Session titles and memory extraction also use the selected LLM.
  assert.ok(requests.length >= 2);
  assert.deepEqual([...new Set(requests)], ["/api/chat"]);
});

test("local setup uses installed models, supports skipping search and needs no external service", async (t) => {
  const { file, baseURL, requests } = await isolated(t);
  const original = globalThis.fetch;
  const outbound: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== baseURL) {
        outbound.push(url.hostname);
        throw Error("offline");
      }
      return original(input, init);
    },
  );
  await completeOnboardingConfig(
    {
      provider: "ollama",
      providerOptions: { baseURL },
      searchProvider: "disabled",
      searchOptions: {},
    },
    undefined,
    file,
  );
  const config = new Config(file);
  assert.equal(config.llm.llmOptions.model, "fixture:latest");
  assert.equal(config.search.enabled, false);
  assert.equal(config.defaultTranscription.provider, "audio-cpp");
  assert.equal(config.voice.decision, undefined);
  assert.equal(config.voice.tts?.provider, "audio-cpp");
  assert.equal(
    config.voice.tts?.model,
    "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
  );
  assert.equal(config.voice.tts?.voice, "alba");
  assert.deepEqual(outbound, []);
  assert.deepEqual(requests, ["/api/tags"]);
});
function fixtureResult() {
  return {
    type: "agentResultEvent",
    agent: { cancelSignal: new AbortController().signal },
    result: {
      stopReason: "endTurn",
      lastMessage: {
        role: "assistant",
        content: [{ type: "textBlock", text: "Bonjour aussi." }],
      },
    },
  } as unknown as AgentResultEvent;
}

test(
  "speech input, decision routing and output are independent across configurations",
  { timeout: 20000 },
  async (t) => {
    const { file, baseURL, config, requests } = await isolated(t);
    const played: string[] = [];
    // Exercise dispatch without opening a microphone, speaker or network TTS connection.
    for (const provider of ["native", "audio-cpp", "litellm"] as const) {
      t.mock.method(speechProviders[provider], "create", () => ({
        play(text: string, done: (ok: boolean) => void) {
          played.push(provider + ":" + text);
          done(true);
        },
        interrupt() {},
        stop() {},
      }));
    }
    const external: string[] = [];
    const fetch = globalThis.fetch;
    t.mock.method(
      globalThis,
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        );
        if (url.protocol !== "data:" && url.origin !== baseURL) {
          external.push(url.protocol + "//" + url.hostname);
          throw Error("unexpected service");
        }
        return fetch(input, init);
      },
    );
    for (const transcription of ["omitted", "explicit local", "gateway"])
      for (const decisions of [false, true])
        for (const tts of ["omitted", "native", "cloud", "muted"]) {
          const usesGateway =
            transcription === "gateway" ||
            decisions ||
            tts === "cloud" ||
            tts === "muted";
          const settings = {
            ...config,
            providers: usesGateway
              ? [
                  ...config.providers,
                  {
                    name: "gateway",
                    provider: "openai",
                    options: { baseURL, apiKey: "fixture" },
                  },
                ]
              : config.providers,
            transcriptions:
              transcription === "omitted"
                ? undefined
                : transcription === "explicit local"
                  ? [{ name: "Cohere", provider: "audio-cpp", options: {} }]
                  : [
                      {
                        name: "file",
                        provider: "gateway",
                        options: { model: "speech", transport: "file" },
                      },
                    ],
            voice: {
              foreground: false,
              screenshot: false,
              readback: tts === "muted" ? false : undefined,
              decision: decisions
                ? { provider: "gateway", model: "route" }
                : undefined,
              tts:
                tts === "omitted"
                  ? undefined
                  : tts === "native"
                    ? { provider: "native" }
                    : {
                        provider: "litellm",
                        connection: "gateway",
                        model: "voice",
                      },
            },
          };
          await writeFile(file, JSON.stringify(settings));
          const final = Promise.withResolvers<string>();
          let input: Promise<void> | undefined;
          let session: VoiceSession | undefined;
          const controller = new VoiceController({
            start(model, emit) {
              assert.equal(
                model.kind,
                transcription === "gateway" ? "litellm" : "audio-cpp",
              );
              session = new VoiceSession(
                model,
                emit,
                model.kind === "audio-cpp"
                  ? async () => ({
                      send() {},
                      async commit() {
                        return "Bonjour";
                      },
                      stop() {},
                    })
                  : undefined,
              );
              input = session.run(async function* (_signal, ready) {
                ready();
                for (let i = 0; i < 36; i++)
                  yield { samples: new Int16Array(320), speech: i < 12 };
              });
            },
            pause() {
              session?.pause();
            },
            dispose() {
              session?.stop();
            },
          });
          function notify(e: VoiceEvent) {
            if (e.type === "error") final.reject(Error(e.text));
            if (e.type === "final") final.resolve(e.text);
          }
          const options = {
            owner: "test",
            steering: new ChatTurnSteeringController(),
            running: () => false,
            cancel: assert.fail,
            notify,
          };
          try {
            controller.start(options);
            const text = await final.promise;
            assert.equal(text, "Bonjour");
            const active = controller.session("test")!;
            assert.match(active.prompt(text).text, /Bonjour/);
            active.output(fixtureResult());
            await input;
            const expected =
              tts === "muted"
                ? []
                : [
                    (tts === "omitted"
                      ? "audio-cpp"
                      : tts === "cloud"
                        ? "litellm"
                        : tts) + ":Bonjour aussi.",
                  ];
            assert.deepEqual(played.splice(0), expected);
            assert.deepEqual(requests.splice(0), [
              ...(transcription === "gateway"
                ? ["/v1/audio/transcriptions"]
                : []),
              ...(decisions ? ["/v1/decisions"] : []),
            ]);
          } finally {
            controller.dispose();
          }
        }
    assert.deepEqual(external, []);
  },
);

test("microphone tests bypass routing and playback, failed routing returns to chat", async (t) => {
  const { file, baseURL, config, requests } = await isolated(t);
  await writeFile(
    file,
    JSON.stringify({
      ...config,
      providers: [
        ...config.providers,
        {
          name: "broken",
          provider: "openai",
          options: { baseURL: baseURL + "/unavailable", apiKey: "fixture" },
        },
      ],
      voice: {
        foreground: false,
        screenshot: false,
        decision: { provider: "broken", model: "decision" },
        tts: { provider: "elevenlabs", secret: "unavailable:key" },
      },
    }),
  );
  let send!: (event: VoiceEvent) => void;
  const controller = new VoiceController({
    start(_, notify) {
      send = notify;
    },
    pause() {},
    dispose() {},
  });
  t.after(() => controller.dispose());
  const events: VoiceEvent[] = [];
  const options = {
    owner: "test",
    steering: new ChatTurnSteeringController(),
    running: () => false,
    cancel: assert.fail,
  };
  const spoken = t.mock.method(PcmPlayer.prototype, "play", () =>
    assert.fail("No spoken response requested"),
  );
  for (const test of [true, false]) {
    const final = Promise.withResolvers<void>();
    controller.start({
      ...options,
      test,
      notify(event) {
        events.push(event);
        if (event.type === "final") final.resolve();
      },
    });
    send({ type: "final", text: "Hola" });
    await final.promise;
    if (test) {
      assert.equal(controller.active, false);
      assert.deepEqual(requests, []);
    } else {
      assert.ok(controller.active);
      assert.deepEqual(requests, ["/unavailable/v1/decisions"]);
      assert.ok(
        events.some(
          (e) => e.type === "status" && e.text.includes("using chat"),
        ),
      );
      assert.match(controller.session("test")!.prompt("Hola").text, /Hola/);
    }
  }
  assert.equal(spoken.mock.callCount(), 0);
});

test("offline setup accepts both built-in inference providers without keys", async (t) => {
  const { file } = await isolated(t);
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw Error("offline");
  });
  for (const provider of ["llama-cpp", "mlx"] as const) {
    await completeOnboardingConfig(
      { provider, providerOptions: {} },
      undefined,
      file,
    );
    const cfg = new Config(file);
    assert.equal(cfg.llm.provider, provider);
    assert.equal(cfg.search.enabled, false);
    assert.equal(cfg.defaultTranscription.provider, "audio-cpp");
  }
  assert.equal(network.mock.callCount(), 0);
});
