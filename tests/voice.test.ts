import { VoiceController } from "../src/core/voice/controller.js";
import type { VoiceEvent } from "../src/core/voice/types.js";
import { defaultTranscriptions } from "../src/core/transcription/config.js";

import { VoiceSession } from "../src/core/voice/session.js";
import { newTranscription } from "../src/core/transcription/settings.js";
import { actionGate, canDispatch } from "../src/core/voice/action-gate.js";
import { parseVoiceCommand } from "../src/core/voice/commands.js";
import test from "node:test";
import assert from "node:assert/strict";
import { SpeechDetector } from "../src/core/voice/audio/input.js";
import { Endpoint } from "../src/core/voice/audio/endpoint.js";
import {
  ChatTurnSteeringController,
  ChatTurnSteeringIntervention,
} from "../src/core/agent/turn-steering.js";

test("endpoint keeps pre-roll, discards brief noise and commits once after acoustic silence", async () => {
  const events: string[] = [];
  let frames = 0;
  const ep = new Endpoint(
    {
      send() {
        frames++;
      },
      async commit() {
        return " hello ";
      },
      stop() {},
    },
    (type, s) => events.push(type + ":" + s),
  );
  async function run(n: number, value: number) {
    for (let i = 0; i < n; i++)
      await ep.frame(new Int16Array(320).fill(value), !!value);
  }
  await run(2, 1);
  await run(20, 0);
  assert.equal(events.length, 0);
  await run(3, 1);
  assert.equal(frames, 12);
  ep.partial = "Open Chrome and";
  await run(32, 0);
  assert.equal(events.length, 2);
  await run(10, 1);
  ep.partial = "open chrome and find";
  await run(50, 0);
  assert.deepEqual(events, [
    "speech:Hearing you…",
    "quiet:",
    "quiet:",
    "status:Finishing…",
    "final:hello",
  ]);
});

test("speech holds the next tool until guidance supersedes it", async () => {
  const c = new ChatTurnSteeringController(),
    gate = new ChatTurnSteeringIntervention(c);
  c.holdSpeech();
  let ran = false;
  const result = Promise.resolve(gate.beforeToolCall({} as never)).then((v) => {
    ran = true;
    return v;
  });
  await Promise.resolve();
  assert.equal(ran, false);
  c.queue([{ text: "wait", attachments: [] }]);
  c.releaseSpeech();
  assert.deepEqual(await result, gate.beforeToolCall({} as never));
  assert.match(c.drainFeedback()!, /wait/);
});

test("only exact slash commands activate voice", () => {
  assert.equal(parseVoiceCommand("/Voice TEST"), "test");
  assert.equal(parseVoiceCommand("/voice off"), "off");
  assert.equal(parseVoiceCommand("/voice"), "toggle");
  assert.equal(parseVoiceCommand("/voiceover"), undefined);
});

test("the second command of a voice batch waits and skips an obsolete action", async () => {
  const c = new ChatTurnSteeringController(),
    gate = new ChatTurnSteeringIntervention(c),
    agent = {};
  c.listening = true;
  await gate.beforeToolCall({ agent } as never);
  const batch = actionGate(agent)!;
  const abort = new AbortController();
  const actions: string[] = [];
  if (await canDispatch(batch, abort.signal)) actions.push("open");
  c.holdSpeech();
  const next = canDispatch(batch, abort.signal);
  c.queue([{ text: "show totals instead", attachments: [] }]);
  c.releaseSpeech();
  if (await next) actions.push("export");
  assert.deepEqual(actions, ["open"]);
  c.holdSpeech();
  const last = canDispatch(batch, abort.signal);
  abort.abort();
  await assert.rejects(last);
  c.endVoice();
  assert.equal(actionGate(agent), undefined);
});

test("a parked session resets once per capture and only publishes distinct partials", async () => {
  let opened = 0,
    resets = 0,
    closed = 0;
  const events: string[] = [];
  const session = new VoiceSession(
    newTranscription("audio-cpp"),
    (e) => events.push(e.type),
    async (_, { emit }) => {
      opened++;
      return {
        send() {
          emit("partial", "你好");
        },
        async commit() {
          return "你好";
        },
        reset() {
          resets++;
        },
        stop() {
          closed++;
        },
      };
    },
  );
  for (let i = 0; i < 2; i++)
    await session.run(async function* (_, ready) {
      ready();
      for (let j = 0; j < 38; j++)
        yield { samples: new Int16Array(320), speech: j < 4 };
    });
  session.stop();
  session.stop();
  assert.equal(opened, 1);
  assert.equal(resets, 2);
  assert.equal(closed, 1);
  assert.equal(events.filter((e) => e === "partial").length, 2);
  assert.equal(events.filter((e) => e === "final").length, 2);
  assert.ok(!events.includes("error"));
});

test("cancellation during commit drops late final text and releases input", async () => {
  const done = Promise.withResolvers<string>(),
    started = Promise.withResolvers<void>();
  const events: string[] = [];
  let released = false;
  const session = new VoiceSession(
    newTranscription("audio-cpp"),
    (e) => events.push(e.type),
    async () => ({
      send() {},
      commit() {
        started.resolve();
        return done.promise;
      },
      stop() {},
    }),
  );
  const run = session.run(async function* () {
    try {
      for (let i = 0; i < 38; i++)
        yield { samples: new Int16Array(320), speech: i < 4 };
    } finally {
      released = true;
    }
  });
  await started.promise;
  session.stop();
  done.resolve("late");
  await run;
  assert.equal(released, true);
  assert.ok(!events.includes("final"));
  assert.ok(!events.includes("error"));
});

function microphone() {
  const steering = new ChatTurnSteeringController();
  const listeners: Array<(event: VoiceEvent) => void> = [];
  const events: VoiceEvent[] = [];
  let cancellations = 0;
  const voice = new VoiceController(
    {
      start(_model, listener) {
        listeners.push(listener);
      },
      pause() {},
      dispose() {},
    },
    () => ({
      providers: [],
      defaultTranscription: defaultTranscriptions()[0]!,
      voice: {
        readback: false,
        foreground: false,
        screenshot: false,
        decision: { provider: "test", model: "test" },
      },
    }),
    () => async (text) =>
      text === "mic off" ? "off" : text === "Stop!" ? "cancel" : "agent",
  );
  function start(owner: string, test = false) {
    voice.start({
      owner,
      test,
      steering,
      running: () => true,
      cancel: () => {
        cancellations++;
      },
      notify: (event) => events.push(event),
    });
    return listeners.at(-1)!;
  }
  return {
    voice,
    events,
    steering,
    start,
    get cancellations() {
      return cancellations;
    },
  };
}

test("a mic test ends after one transcript and stale callbacks cannot steer a new owner", async () => {
  const { voice, events, start, steering } = microphone();
  const old = start("test", true);
  old({ type: "speech", text: "" });
  assert.equal(steering.hearing, undefined);
  old({ type: "final", text: "stop" });
  assert.equal(voice.active, false);
  assert.equal(events.at(-1)?.command, undefined);
  const send = start("chat");
  assert.throws(() => start("another"), /already active/);
  old({ type: "error", text: "late" });
  assert.ok(voice.owns("chat"));
  send({ type: "speech", text: "" });
  assert.ok(steering.hearing);
  send({ type: "final", text: "mic off" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(steering.hearing, undefined);
  assert.equal(steering.listening, false);
  assert.equal(voice.active, false);
});

test("empty speech releases tools, cancellation keeps listening, capture failure cancels held work", async () => {
  const mic = microphone();
  const send = mic.start("chat");
  const speak = () => send({ type: "speech", text: "" });
  speak();
  send({ type: "empty", text: "" });
  assert.equal(mic.steering.hearing, undefined);
  assert.equal(mic.cancellations, 0);
  speak();
  send({ type: "final", text: "Stop!" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(mic.cancellations, 1);
  assert.ok(mic.steering.listening);
  speak();
  send({ type: "error", text: "disconnected" });
  assert.equal(mic.cancellations, 2);
  assert.equal(mic.steering.hearing, undefined);
  assert.equal(mic.voice.active, false);
});

test("the delivery deadline applies only to the outstanding correction", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const mic = microphone();
  const send = mic.start("chat");
  send({ type: "speech", text: "" });
  send({ type: "final", text: "change course" });
  await new Promise((resolve) => setImmediate(resolve));
  mic.steering.releaseSpeech();
  t.mock.timers.tick(3000);
  assert.equal(mic.cancellations, 0);
  send({ type: "speech", text: "" });
  send({ type: "final", text: "wait" });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(3000);
  assert.equal(mic.cancellations, 1);
  mic.voice.dispose();
});

test("transcription adapters can request more time to commit", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const extended of [true, false]) {
    const pending = Promise.withResolvers<string>(),
      started = Promise.withResolvers<void>();
    const events: VoiceEvent[] = [];
    const session = new VoiceSession(
      newTranscription("audio-cpp"),
      (e) => events.push(e),
      async () => ({
        commitTimeoutMs: extended ? 15000 : undefined,
        send() {},
        commit() {
          started.resolve();
          return pending.promise;
        },
        stop() {},
      }),
    );
    const run = session.run(async function* (_, ready) {
      ready();
      for (let i = 0; i < 38; i++)
        yield { samples: new Int16Array(320), speech: i < 4 };
    });
    await started.promise;
    t.mock.timers.tick(5500);
    assert.equal(session.stopped, !extended);
    pending.resolve("短い");
    await run;
    assert.equal(
      events.some((e) => e.type === "final"),
      extended,
    );
    assert.equal(
      events.some((e) => e.type === "error"),
      !extended,
    );
    session.stop();
  }
});

test("short pauses keep captions steady and overlapping speech keeps the tool hold", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { start, voice, events, steering } = microphone();
  const send = start("chat");
  const ready = () =>
    send({ type: "status", text: "Listening · model", listening: true });
  ready();
  assert.equal(events.at(-1)?.text, "Listening");
  for (const text of ["one", "two"]) {
    send({ type: "speech", text: "Hearing you…" });
    send({ type: "partial", text });
    send({ type: "status", text: "Finishing…" });
    send({ type: "final", text });
    ready();
    t.mock.timers.tick(900);
    assert.equal(events.at(-1)?.text, text);
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    events.slice(2).map((e) => e.text),
    ["one", "two", "one", "two"],
  );
  steering.finishSpeech();
  assert.ok(steering.hearing);
  steering.finishSpeech();
  assert.equal(steering.hearing, undefined);
  t.mock.timers.tick(900);
  assert.equal(events.at(-1)?.text, "Listening");
  voice.stop();
});

test("ambient sound and brief VAD spikes never open the endpoint or interrupt playback", async () => {
  const detector = new SpeechDetector();
  const events: string[] = [];
  const sent: Int16Array[] = [];
  const endpoint = new Endpoint(
    {
      send: (frame) => sent.push(frame),
      commit: async () => "stop",
      stop() {},
    },
    (type) => events.push(type),
  );
  async function feed(count: number, level: number, voice: boolean) {
    for (let i = 0; i < count; i++) {
      const frame = Int16Array.from({ length: 320 }, (_, j) =>
        j % 2 ? level : -level,
      );
      await endpoint.frame(frame, detector.frame(frame, voice));
    }
  }
  await feed(80, 100, false);
  await feed(40, 125, true);
  await feed(3, 2500, true);
  await feed(10, 100, true);
  await feed(4, 900, true);
  await feed(16, 100, false);
  assert.deepEqual(events, []);
  assert.equal(sent.length, 0);
  await feed(8, 650, true);
  assert.deepEqual(events, ["speech"]);
  assert.equal(sent.filter((f) => f[1] === 650).length, 8);
  await feed(35, 100, false);
  assert.equal(events.at(-1), "final");
});
