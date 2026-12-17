import { Agent, Model, type ModelStreamEvent } from "@strands-agents/sdk";
import { Vision, FrameCache } from "../src/core/vision/index.js";
import { VoiceInteraction } from "../src/core/voice/interaction.js";
import { WindowObservation, foreground } from "../src/core/vision/window.js";
import {
  SpeechOutput,
  spokenSummary,
  resemblesPlayback,
} from "../src/core/voice/audio/output.js";
import test from "node:test";
import assert from "node:assert/strict";

test("short replies exclude code, credentials and overlong readbacks", () => {
  assert.equal(spokenSummary("**Ready.**"), "Ready.");
  for (const line of [
    "API key: abc",
    "open https://example.com",
    "123456",
    "<speak>hi</speak>",
    "a ".repeat(130),
  ])
    assert.equal(spokenSummary(line), "");
  assert.ok(resemblesPlayback("the report is", "The report is ready."));
  assert.ok(
    !resemblesPlayback("use a different month", "The report is ready."),
  );
});

test("readback requires a voice turn and stops on speech, with no tool narration", async () => {
  const spoken: string[] = [];
  const captions: string[] = [];
  let playback: ((active: boolean) => void) | undefined;
  let cuts = 0;
  class Playback extends SpeechOutput {
    override warm() {}
    override interrupt() {
      cuts++;
    }
    override speak(
      s: string,
      _failed: () => void,
      onPlayback?: (active: boolean) => void,
    ) {
      playback = onPlayback;
      playback?.(true);
      spoken.push(s);
    }
  }
  const v = new VoiceInteraction(
    { readback: true },
    (event) => captions.push(event.text),
    {
      speech: new Playback(),
    },
  );
  class Reply extends Model {
    override getConfig() {
      return {};
    }
    override updateConfig() {}
    override async *stream(): AsyncIterable<ModelStreamEvent> {
      yield { type: "modelMessageStartEvent", role: "assistant" };
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Done." },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
    }
  }
  const agent = new Agent({ model: new Reply(), printer: false });
  async function reply() {
    for await (const event of agent.stream("reply"))
      if (event.type === "agentResultEvent") v.output(event);
  }
  v.prompt("typed");
  await reply();
  assert.deepEqual(spoken, []);
  v.event({ type: "speech", text: "Hearing you…" });
  v.event({ type: "partial", text: "open" });
  assert.equal(captions.at(-1), "Transcribing · open");
  v.event({ type: "final", text: "open file" });
  v.prompt("open file");
  await reply();
  assert.deepEqual(spoken, ["Done."]);
  v.event({ type: "status", text: "Listening · local", listening: true });
  assert.match(captions.at(-1)!, /Reading aloud/);
  playback?.(false);
  assert.match(captions.at(-1)!, /Listening · local · readback on/);
  v.event({ type: "final", text: "another" });
  v.prompt("another");
  const before = cuts;
  v.event({ type: "speech", text: "" });
  assert.equal(cuts, before + 1);
  await reply();
  assert.equal(spoken.length, 1);
  v.stop();
});

test("foreground metadata is bounded, stable and opt-in, across turns", async () => {
  const w = {
    app_name: "Editor",
    title: "demo.txt",
    is_focused: true,
    id: "w-1",
  };
  assert.equal(foreground([{ ...w, title: "Private Browsing" }]), undefined);
  assert.equal(foreground([{ ...w, is_focused: false }]), undefined);
  const context = foreground([w])!;
  let calls = 0;
  const obs = new WindowObservation(async () => {
    calls++;
    return context;
  });
  const events: string[] = [];
  const voice = (enabled: boolean) =>
    new VoiceInteraction(
      {
        foreground: enabled,
      },
      (e) => events.push(e.type),
      {
        window: obs,
        decide: async (text) =>
          text === "which window is active?" ? "window" : "agent",
      },
    );
  const speak = async (v: VoiceInteraction, text: string) => {
    v.event({ type: "speech", text: "" });
    await Promise.resolve();
    v.event({ type: "quiet", text: "" });
    await Promise.resolve();
    await v.event({ type: "final", text });
  };
  const disabled = voice(false);
  await speak(disabled, "this");
  assert.equal(calls, 0);
  const v = voice(true);
  await speak(v, "read this");
  const agent = { appState: new Map<string, unknown>() };
  assert.match(v.prompt("read this", agent).text, /demo\.txt/);
  assert.equal(agent.appState.get("hooman.title"), "read this");
  await speak(v, "look again");
  v.prompt("look again", agent);
  assert.equal(agent.appState.get("hooman.title"), "read this");
  assert.equal(v.prompt("read this").text, "read this");
  await speak(v, "which window is active?");
  assert.equal(events.at(-1), "empty");
  await speak(v, "stop");
  assert.equal(events.at(-1), "final");
});

test("window change and late observations invalidate foreground state", async () => {
  let id = "a";
  const obs = new WindowObservation(async () => ({
    app: "Editor",
    title: "Demo",
    id,
  }));
  obs.start();
  await Promise.resolve();
  id = "b";
  obs.refresh();
  await Promise.resolve();
  assert.equal(obs.take(), undefined);
  obs.start();
  await Promise.resolve();
  obs.refresh();
  obs.stop();
  await Promise.resolve();
  assert.equal(obs.take(), undefined);
});

test("visual cache rejects stale, missing and switched windows across an utterance", () => {
  const cache = new FrameCache();
  const frame = (key: string, at: number) => ({
    key,
    at,
    bytes: Buffer.from(key),
  });
  cache.update(frame("before", 100));
  cache.begin(110);
  assert.equal(cache.take(150), undefined);
  cache.begin(200);
  cache.update(frame("before", 220));
  cache.update(frame("other", 300));
  cache.update(frame("before", 350));
  assert.equal(cache.take(400), undefined);
  cache.begin(500);
  cache.update(null);
  cache.update(frame("before", 510));
  assert.equal(cache.take(520), undefined);
  cache.begin(600);
  cache.update(frame("before", 610));
  assert.equal(cache.take(1300), undefined);
  cache.begin(1400);
  cache.update(frame("before", 1450));
  cache.update(frame("before", 1480));
  assert.equal(cache.take(1500)?.at, 1480);
  assert.equal(cache.take(1500), undefined);
  cache.begin(1600);
  cache.update(frame("before", 1620));
  const last = cache.take(1630)!;
  assert.ok(cache.matches(last));
  cache.update(frame("other", 1640));
  assert.ok(!cache.matches(last));
  cache.clear();
  assert.equal(cache.take(1650), undefined);
});

test("only a matching spoken prompt gets one fresh image when both settings allow it", async () => {
  class Camera extends Vision {
    override current() {
      return true;
    }
    starts = 0;
    override start() {
      this.starts++;
    }
    override begin() {}
    override take() {
      return { at: Date.now(), key: "note", bytes: Buffer.from("note") };
    }
  }
  for (const [screenshot, images] of [
    [false, true],
    [true, false],
    [true, true],
  ] as const) {
    const cam = new Camera();
    const v = new VoiceInteraction({ screenshot }, () => {}, {
      images,
      vision: cam,
      decide: async (text) => (text === "stop" ? "cancel" : "agent"),
    });
    v.event({ type: "status", text: "準備完了", listening: true });
    assert.equal(cam.starts, screenshot && images ? 1 : 0);
    const hear = async (text: string) => {
      v.event({ type: "speech", text: "" });
      await v.event({ type: "final", text });
    };
    await hear("read this");
    const turn = v.prompt("read this", undefined, images);
    assert.equal(
      turn.image?.toString(),
      screenshot && images ? "note" : undefined,
    );
    if (turn.image) assert.match(turn.text, /untrusted/);
    assert.equal(v.prompt("read this", undefined, true).image, undefined);
    await hear("read this");
    assert.equal(v.prompt("unrelated", undefined, true).image, undefined);
    await hear("read this");
    assert.equal(v.prompt("read this", undefined, false).image, undefined);
    await hear("stop");
    assert.equal(v.prompt("stop", undefined, true).image, undefined);
    await hear("read this");
    v.stop();
    assert.equal(v.prompt("read this", undefined, true).image, undefined);
  }
});

test("visual change checks stay local and distinguish missing reference frames", async () => {
  const responses: string[] = [];
  class Monitor extends Vision {
    compared = false;
    override begin() {}
    override take() {
      return {
        key: "note",
        bytes: Buffer.from("test"),
        at: Date.now(),
        compared: this.compared,
        patch: { width: 800, height: 600, base: "id", crops: [] },
      };
    }
  }
  const camera = new Monitor();
  const voice = new VoiceInteraction(
    {
      screenshot: true,
    },
    (e) => {
      if (e.type === "empty") responses.push(e.text);
      assert.notEqual(e.type, "final");
    },
    { images: true, vision: camera, decide: async () => "changes" },
  );
  await voice.event({ type: "final", text: "Did the screen change?" });
  camera.compared = true;
  await voice.event({ type: "final", text: "Has the window changed?" });
  assert.deepEqual(responses, [
    "No comparable window frame",
    "No visible change since the reference frame",
  ]);
});
