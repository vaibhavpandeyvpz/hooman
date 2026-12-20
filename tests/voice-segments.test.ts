import assert from "node:assert/strict";
import test from "node:test";
import { VoiceSession } from "../src/core/voice/session.js";
import type { VoiceEvent } from "../src/core/voice/types.js";
import { newTranscription } from "../src/core/transcription/settings.js";
import type { TranscriptionSession } from "../src/core/transcription/types.js";

function frame(id: number, speech = true) {
  const samples = new Int16Array(320);
  samples[0] = id & 255;
  samples[2] = id >> 8;
  if (speech) samples[1] = 3000;
  return { samples, speech };
}

function fixture(commit: (n: number) => Promise<string>, partials = false) {
  const events: VoiceEvent[] = [],
    batches: number[][] = [];
  let current: number[] = [];
  const session = new VoiceSession(
    newTranscription("audio-cpp"),
    (event) => events.push(event),
    async (_, { emit }) =>
      ({
        send(samples) {
          current.push(samples[0]! + (samples[2]! << 8));
          if (partials && current.length === 1) emit("partial", "draft");
        },
        commit() {
          batches.push(current);
          current = [];
          return commit(batches.length);
        },
        stop() {},
      }) satisfies TranscriptionSession,
  );
  return { session, events, batches };
}

test("continuous speech stays one request for over five minutes with no gaps or replay", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { session, events, batches } = fixture(
    async (n) => "repeat " + n,
    true,
  );
  const total = 16000;
  await session.run(async function* (_, ready) {
    ready();
    for (let i = 0; i < total + 34; i++) {
      t.mock.timers.tick(20);
      yield frame(i, i < total);
    }
  });
  assert.equal(session.stopped, false);
  assert.ok(batches.length > 10);
  assert.ok(batches.every((b) => b.length <= 1500));
  assert.deepEqual(
    batches.flat(),
    Array.from({ length: total + 34 }, (_, i) => i),
  );
  const text = batches.map((_, i) => "repeat " + (i + 1)).join(" ");
  assert.deepEqual(
    events.filter((e) => e.type === "final"),
    [{ type: "final", text }],
  );
  assert.ok(
    events.some((e) => e.type === "partial" && e.text === "repeat 1 draft"),
  );
  assert.equal(events.filter((e) => e.type === "speech").length, 1);
  assert.equal(events.filter((e) => e.listening).length, 2);
  assert.equal(
    events.filter((e) => e.type === "empty" || e.type === "error").length,
    0,
  );
  session.stop();
});

test("audio continues through a slow commit, then a new request starts cleanly", async () => {
  const delayed = Promise.withResolvers<string>();
  const { session, events, batches } = fixture(async (n) =>
    n === 1 ? delayed.promise : n === 2 ? "again" : "next",
  );
  await session.run(async function* () {
    for (let i = 0; i < 2000; i++) {
      if (i === 1700) {
        assert.equal(batches.length, 1);
        assert.ok(!events.some((e) => e.type === "final"));
        delayed.resolve("again");
      }
      yield frame(i, i < 1000 || i >= 1010);
    }
    for (let i = 2000; i < 2034; i++) yield frame(i, false);
    for (let i = 2034; i < 2100; i++) yield frame(i);
  });
  assert.equal(batches[0]!.length, 1005);
  assert.deepEqual(
    batches.flat(),
    Array.from({ length: 2100 }, (_, i) => i),
  );
  assert.deepEqual(
    events.filter((e) => e.type === "final").map((e) => e.text),
    ["again again", "next"],
  );
  session.stop();
});

for (const recover of [true, false])
  test(
    "unconfirmed tail " +
      (recover
        ? "retries without losing prior text"
        : "never submits an incomplete request"),
    async () => {
      const { session, events, batches } = fixture(
        async (n) => (n === 1 ? "do" : n === 3 && recover ? "not proceed" : ""),
        true,
      );
      await session.run(async function* () {
        for (let i = 0; i < 1550; i++) yield frame(i, i < 1516);
      });
      assert.equal(batches.length, 3);
      assert.deepEqual(batches[1], batches[2]);
      assert.deepEqual(
        events.filter((e) => e.type === "final").map((e) => e.text),
        recover ? ["do not proceed"] : [],
      );
      assert.equal(
        events.some((e) => e.type === "error"),
        !recover,
      );
      session.stop();
    },
  );

test("cancel during segment confirmation discards queued audio and late results", async () => {
  const pending = Promise.withResolvers<string>();
  const { session, events, batches } = fixture(() => pending.promise);
  await session.run(async function* () {
    for (let i = 0; i < 1600; i++) yield frame(i);
    session.stop();
    pending.resolve("late");
  });
  assert.equal(batches.length, 1);
  assert.ok(!events.some((e) => e.type === "final" || e.type === "partial"));
});

test("the old cutoff, exact boundaries and trailing silence all deliver one prompt", async () => {
  for (const voiced of [
    999, 1000, 1001, 1299, 1300, 1399, 1400, 1401, 1500, 1501, 2800,
  ]) {
    const { session, events, batches } = fixture(async (n) => String(n));
    await session.run(async function* () {
      for (let i = 0; i < voiced + 34; i++) yield frame(i, i < voiced);
    });
    assert.deepEqual(
      batches.flat(),
      Array.from({ length: voiced + 34 }, (_, i) => i),
    );
    assert.equal(events.filter((e) => e.type === "final").length, 1);
    assert.equal(
      events.at(-2)?.text,
      batches.map((_, i) => String(i + 1)).join(" "),
    );
    session.stop();
  }
});

test("an unconfirmed first segment is retried before any later audio", async () => {
  const { session, events, batches } = fixture(
    async (n) => ["", "first", "second"][n - 1] ?? "",
  );
  await session.run(async function* () {
    for (let i = 0; i < 1550; i++) yield frame(i);
  });
  assert.deepEqual(batches[0], batches[1]);
  assert.deepEqual(
    batches.slice(1).flat(),
    Array.from({ length: 1550 }, (_, i) => i),
  );
  assert.deepEqual(
    events.filter((e) => e.type === "final").map((e) => e.text),
    ["first second"],
  );
  session.stop();
});

test("a rejected later segment cannot trigger a partial agent command", async () => {
  const { session, events } = fixture(async (n) => {
    if (n === 1) return "send it";
    throw Error("Disconnected");
  });
  await session.run(async function* () {
    for (let i = 0; i < 1550; i++) yield frame(i);
  });
  assert.equal(events.filter((e) => e.type === "error").length, 1);
  assert.ok(!events.some((e) => e.type === "final"));
});

test("a slow segment has time to complete without ending the listening session", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const delayed = Promise.withResolvers<string>();
  const { session, events } = fixture(async (n) =>
    n === 1 ? delayed.promise : "last",
  );
  await session.run(async function* () {
    for (let i = 0; i < 1500; i++) yield frame(i);
    t.mock.timers.tick(16000);
    assert.equal(session.stopped, false);
    delayed.resolve("first");
  });
  assert.ok(events.some((e) => e.type === "final" && e.text === "first last"));
  session.stop();
});

test("short hesitations at varying positions never lose or reorder frames", async () => {
  let seed = 1729;
  const random = () => (seed = (seed * 16807) % 2147483647);
  for (let trial = 0; trial < 20; trial++) {
    const { session, events, batches } = fixture(async (n) => String(n));
    const expected: number[] = [];
    await session.run(async function* () {
      const length = 1450 + (random() % 4200);
      let remaining = 0,
        lastVoiced = true;
      for (let i = 0; i < length; i++) {
        if (i > 20 && lastVoiced && random() % 29 === 0)
          remaining = random() % 34;
        const voiced = remaining === 0;
        lastVoiced = voiced;
        if (!voiced) remaining--;
        expected.push(i);
        yield frame(i, voiced);
      }
    });
    assert.deepEqual(batches.flat(), expected);
    assert.ok(batches.every((b) => b.length <= 1500));
    assert.equal(events.filter((e) => e.type === "final").length, 1);
    session.stop();
  }
});

test("an empty long single commit is retried even with no live captions", async () => {
  const { session, events, batches } = fixture(async (n) =>
    n === 1 ? "" : "confirmed",
  );
  await session.run(async function* () {
    for (let i = 0; i < 1150; i++) yield frame(i, i < 1116);
  });
  assert.deepEqual(batches[0], batches[1]);
  assert.deepEqual(
    events.filter((e) => e.type === "final").map((e) => e.text),
    ["confirmed"],
  );
  session.stop();
});

test("VAD dropouts during audible speech do not force a split, and quiet PCM does", async () => {
  const { session, batches, events } = fixture(async (n) => String(n));
  await session.run(async function* () {
    for (let i = 0; i < 1500; i++) {
      const item = frame(i, i < 1200 || i >= 1210);
      item.speech = i < 1030 || i >= 1042;
      yield item;
    }
  });
  assert.equal(batches[0]?.length, 1205);
  assert.equal(batches.length, 2);
  assert.equal(events.filter((e) => e.type === "speech").length, 1);
  assert.deepEqual(
    events.filter((e) => e.type === "final").map((e) => e.text),
    ["1 2"],
  );
  session.stop();
});
