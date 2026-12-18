import { NativePlayer } from "../src/core/tts/playback/native.js";
import {
  Agent,
  Model,
  tool,
  type BeforeToolsEvent,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { z } from "zod";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { SpeechCoordinator } from "../src/core/voice/speech/coordinator.js";
import { SpeechOutput, spokenSummary } from "../src/core/voice/audio/output.js";
import { VoiceInteraction } from "../src/core/voice/interaction.js";
import {
  playbackMode,
  setPlaybackMode,
  VoiceOptionsSchema,
} from "../src/core/voice/types.js";

class FakeSpeech extends SpeechOutput {
  lines: string[] = [];
  callbacks: Array<(active: boolean) => void> = [];
  failures: Array<() => void> = [];
  cuts = 0;
  override warm() {}
  override interrupt() {
    this.cuts++;
  }
  override speak(
    text: string,
    failed: () => void,
    playback: (active: boolean) => void,
  ) {
    this.lines.push(text);
    this.callbacks.push(playback);
    this.failures.push(failed);
    playback(true);
  }
}

test("legacy and explicit playback settings round trip without changing other options", () => {
  assert.equal(playbackMode({}), "final");
  assert.equal(playbackMode({ readback: false }), "off");
  const progress = setPlaybackMode({ foreground: false }, "progress");
  assert.equal(playbackMode(VoiceOptionsSchema.parse(progress)), "progress");
  assert.equal(progress.foreground, false);
  assert.equal(playbackMode(setPlaybackMode(progress, "off")), "off");
  assert.equal(playbackMode(setPlaybackMode(progress, "final")), "final");
  assert.throws(() => VoiceOptionsSchema.parse({ speechMode: "continuous" }));
});

function fixture() {
  const speech = new FakeSpeech(),
    controller = new AbortController();
  let at = 0;
  const events: boolean[] = [];
  let failures = 0;
  const q = new SpeechCoordinator(
    speech,
    (a) => events.push(a),
    () => failures++,
    () => at,
  );
  const progress = (text: string) =>
    q.progress({
      agent: { cancelSignal: controller.signal },
      message: {
        role: "assistant",
        content: [
          { type: "reasoningBlock", text: "private" },
          { type: "textBlock", text },
          { type: "toolUseBlock", toolUseId: "id", input: { value: "secret" } },
        ],
      },
    } as unknown as BeforeToolsEvent);
  return {
    speech,
    events,
    controller,
    q,
    progress,
    get failures() {
      return failures;
    },
    advance(ms: number) {
      at += ms;
    },
  };
}

test("pacing, latest-only queue, final priority and stale callbacks", () => {
  const { speech, events, q, progress, advance } = fixture();
  progress("確認中です。");
  advance(5000);
  progress("Too soon");
  advance(2000);
  progress("Old update");
  progress("Newer update");
  assert.deepEqual(speech.lines, ["確認中です。"]);
  q.final("完了しました。");
  speech.callbacks[0]!(false);
  assert.deepEqual(speech.lines, ["確認中です。", "完了しました。"]);
  q.interrupt();
  progress("Une autre tâche.");
  speech.callbacks[1]!(false);
  assert.equal(events.at(-1), true);
  speech.callbacks[2]!(false);
  assert.equal(events.at(-1), false);
  advance(8000);
  progress("Une autre tâche!");
  q.final("Une autre tâche.");
  assert.equal(speech.lines.length, 3);
});
test("cancellation and playback failure discard waiting speech", () => {
  const f = fixture();
  f.progress("One");
  f.advance(8000);
  f.progress("Two");
  f.controller.abort();
  f.speech.callbacks[0]!(false);
  assert.equal(f.speech.cuts, 1);
  assert.deepEqual(f.speech.lines, ["One"]);
  const g = fixture();
  g.progress("Initial");
  g.advance(8000);
  g.progress("Queued");
  g.speech.failures[0]!();
  assert.equal(g.failures, 1);
  assert.deepEqual(g.speech.lines, ["Initial"]);
  g.q.final("Final");
  assert.deepEqual(g.speech.lines, ["Initial", "Final"]);
});
test("completed progress excludes credentials, markup, code, multiline and oversized blocks", () => {
  const { speech, progress } = fixture();
  for (const text of [
    "token=abc",
    "[[rate 10]]",
    "लॉगिन १२३४५",
    "<tag>",
    "one\ntwo",
    "निजी: xyz",
    "a `command`",
    "x ".repeat(120),
    "https://example.org",
  ])
    progress(text);
  assert.deepEqual(speech.lines, []);
  assert.equal(spokenSummary("[[slnc 100]]"), "");
  progress("मैं दस्तावेज़ देख रहा हूँ।");
  assert.deepEqual(speech.lines, ["मैं दस्तावेज़ देख रहा हूँ।"]);
});

class Task extends Model {
  calls = 0;
  override updateConfig() {}
  override getConfig() {
    return {};
  }
  override async *stream(): AsyncIterable<ModelStreamEvent> {
    const first = ++this.calls === 1;
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    for (const text of first ? ["Estoy ", "buscando."] : ["Terminé."])
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text },
      };
    yield { type: "modelContentBlockStopEvent" };
    if (first) {
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: "lookup", toolUseId: "lookup_1" },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: '{"private":"hidden"}' },
      };
      yield { type: "modelContentBlockStopEvent" };
    }
    yield {
      type: "modelMessageStopEvent",
      stopReason: first ? "toolUse" : "endTurn",
    };
  }
}
test("real SDK stream speaks before tool execution, never waits for TTS, and respects typed, interrupted, final-only and off modes", async () => {
  for (const mode of [
    "progress",
    "interrupted",
    "typed",
    "final",
    "off",
  ] as const) {
    const speech = new FakeSpeech(),
      model = new Task();
    const v = new VoiceInteraction(
      {
        speechMode: mode === "final" ? "final" : "progress",
        readback: mode !== "off",
      },
      () => {},
      { speech },
    );
    const during: string[][] = [];
    const agent = new Agent({
      model,
      printer: false,
      tools: [
        tool({
          name: "lookup",
          description: "test",
          inputSchema: z.object({ private: z.string() }),
          callback: async () => {
            during.push([...speech.lines]);
            if (mode === "interrupted") v.event({ type: "speech", text: "" });
            return { text: "private result" };
          },
        }),
      ],
    });
    if (mode !== "typed") await v.event({ type: "final", text: "Buscar" });
    const { text } = v.prompt("Buscar", agent);
    const progress = mode === "progress" || mode === "interrupted";
    assert.equal(text.includes("Spoken progress"), progress);
    for await (const e of agent.stream(text)) {
      if (e.type === "beforeToolsEvent" || e.type === "agentResultEvent")
        v.output(e);
    }
    assert.equal(model.calls, 2);
    assert.deepEqual(during, [progress ? ["Estoy buscando."] : []]);
    speech.callbacks[0]?.(false);
    assert.deepEqual(
      speech.lines,
      mode === "progress"
        ? ["Estoy buscando.", "Terminé."]
        : mode === "final"
          ? ["Terminé."]
          : mode === "interrupted"
            ? ["Estoy buscando."]
            : [],
    );
    v.stop();
  }
});

test("platform players use stdin, keep Windows warm and discard callbacks from interrupted children", () => {
  for (const platform of ["win32", "darwin", "linux"] as const) {
    for (const installed of [true, false]) {
      const workers: Array<{
        cmd: string;
        args: string[];
        events: EventEmitter;
        stdout: PassThrough;
        stdin: PassThrough;
        killed: boolean;
      }> = [];
      const speaker = new SpeechOutput(
        new NativePlayer(
          {},
          platform,
          (cmd, args, persistent) => {
            const worker = {
              cmd,
              args,
              events: new EventEmitter(),
              stdin: new PassThrough(),
              stdout: new PassThrough(),
              killed: false,
            };
            workers.push(worker);
            assert.equal(persistent, platform === "win32");
            return Object.assign(worker.events, {
              stdin: worker.stdin,
              stdout: worker.stdout,
              kill() {
                worker.killed = true;
                return true;
              },
            }) as unknown as ChildProcess;
          },
          () => installed,
        ),
      );
      const states: boolean[] = [];
      const say = () =>
        speaker.speak(
          "言葉",
          () => assert.fail(),
          (a) => states.push(a),
        );
      speaker.warm();
      say();
      const w = workers[0]!;
      assert.ok(!w.args.join(" ").includes("言葉"));
      const windows = platform === "win32";
      assert.equal(
        w.stdin.read().toString().trim(),
        windows ? Buffer.from("言葉").toString("base64") : "言葉",
      );
      if (windows) w.stdout.write("done\r\n");
      else {
        assert.equal(
          w.cmd,
          platform === "darwin"
            ? "/usr/bin/say"
            : installed
              ? "/usr/bin/espeak-ng"
              : "/usr/bin/espeak",
        );
        w.events.emit("exit", 0);
      }
      assert.deepEqual(states, [true, false]);
      say();
      assert.equal(workers.length, windows ? 1 : 2);
      const previous = workers.at(-1)!;
      speaker.interrupt();
      assert.ok(previous.killed);
      say();
      previous.events.emit("exit", 0);
      assert.deepEqual(states, [true, false, true, true]);
      speaker.stop();
      assert.ok(workers.at(-1)!.killed);
    }
  }
});

test("unspoken answers carry over only to the next overlapping voice prompt", async () => {
  const v = new VoiceInteraction({ readback: true }, () => {}, {
    speech: new FakeSpeech(),
  });
  const ask = async (text: string) => {
    v.event({ type: "speech", text: "" });
    await v.event({ type: "final", text });
    return v.prompt(text).text;
  };
  assert.doesNotMatch(await ask("First?"), /answer both questions/);
  const second = await ask("Second?");
  assert.match(second, /answer both questions/);
  const { voiceTranscript } = await import("../src/core/voice/prompt.js");
  assert.equal(voiceTranscript(second)?.text, "Second?");
  v.interrupt();
  assert.doesNotMatch(await ask("Third?"), /answer both questions/);
  v.stop();
});

test("empty mic activity preserves voice progress and final readback", async () => {
  const speech = new FakeSpeech();
  const v = new VoiceInteraction(
    { readback: true, speechMode: "progress" },
    () => {},
    { speech },
  );
  const agent = { cancelSignal: new AbortController().signal };
  const message = (text: string) => ({
    role: "assistant",
    content: [{ type: "textBlock", text }],
  });
  for (const line of [
    "Calculator is open. I’ll open Google now.",
    "I’ll close both.",
  ]) {
    await v.event({ type: "final", text: "request" });
    v.prompt("request");
    v.event({ type: "speech", text: "" });
    v.event({ type: "empty", text: "" });
    v.output({
      type: "beforeToolsEvent",
      agent,
      message: {
        role: "assistant",
        content: [
          ...message(line).content,
          { type: "toolUseBlock", toolUseId: "id" },
        ],
      },
    } as unknown as BeforeToolsEvent);
    assert.equal(speech.lines.at(-1), line);
    speech.callbacks.at(-1)!(false);
    v.event({ type: "speech", text: "" });
    const final =
      "Calculator is open, and Google.com loaded in the browser. What would you like me to do next?";
    v.output({
      type: "agentResultEvent",
      agent,
      result: { stopReason: "endTurn", lastMessage: message(final) },
    } as unknown as Parameters<typeof v.output>[0]);
    assert.equal(speech.lines.at(-1), line);
    v.event({ type: "empty", text: "" });
    assert.equal(speech.lines.at(-1), final);
  }
  v.stop();
});
