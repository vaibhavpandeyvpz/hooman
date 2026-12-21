import { SpeechOutput } from "../src/core/voice/audio/output.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Agent, Model, tool, type ModelStreamEvent } from "@strands-agents/sdk";
import { z } from "zod";
import { observationPlugin } from "../src/core/agent/observations.js";
import { parseAnswer } from "../src/core/decisions/index.js";
import { question } from "../src/core/decisions/routes.js";
import {
  candidates,
  stillPresent,
  type Control,
} from "../src/core/vision/controls.js";
import { WindowObservation } from "../src/core/vision/window.js";
import { VoiceInteraction } from "../src/core/voice/interaction.js";

const w = { id: "w1", app: "مثال", title: "private title" };
const bounds = { x: 5, y: 10, width: 15, height: 10 };
function button(name: string, i = 1) {
  return {
    name,
    role: "button",
    ref_id: "@sabc:e" + i,
    bounds,
    available_actions: ["Click"],
    value: "private value",
  };
}
function snapshot(...children: unknown[]) {
  return {
    window: w,
    app: w.app,
    complete: true,
    snapshot_id: "sabc",
    tree: { bounds: { x: 0, y: 0, width: 800, height: 600 }, children },
  };
}
test("named controls preserve original labels across scripts, exclude inaccessible targets and reject ambiguity before truncation", () => {
  const items = [
    button("計算"),
    { ...button("खोजें", 2), role: "tab" },
    { ...button("ملف", 3), role: "menuitem" },
    { ...button("अगला", 4), role: "link" },
  ];
  const frame = snapshot(
    ...items,
    { ...button("🔒"), states: ["disabled"] },
    { ...button("👁"), bounds: { ...bounds, x: -50 } },
    { ...button("秘密"), role: "textbox" },
    { ...button("≡"), available_actions: ["SetFocus"] },
    button("ä"),
    button("a\u0308"),
    { ...button("✖"), ref_id: "@sother:e1" },
    { states: ["hidden"], children: [button("invisible")] },
  );
  const controls = candidates(frame, w);
  assert.deepEqual(
    controls.map((c) => c.name),
    items.map((i) => i.name),
  );
  assert.deepEqual(candidates({ ...frame, complete: false }, w), []);
  assert.deepEqual(candidates(frame, { ...w, id: "w2" }), []);
  const many = candidates(
    snapshot(
      button("duplicate"),
      ...Array.from({ length: 60 }, (_, i) => button("項目" + i, i + 2)),
      button("duplicate", 64),
    ),
    w,
  );
  assert.equal(many.length, 32);
  assert.ok(!many.some((c) => c.name === "duplicate"));
  const first = controls[0]!;
  assert.ok(stillPresent(first, candidates(snapshot(button("計算", 2)), w)));
  for (const item of [
    button("計算機"),
    { ...button("計算"), role: "tab" },
    { ...button("計算"), bounds: { ...bounds, y: 17 } },
  ])
    assert.ok(!stillPresent(first, candidates(snapshot(item), w)));
});
test("decision input only exposes labels and roles; a click must refer to this request's choices", () => {
  const items = candidates(snapshot(button("計算")), w);
  const q = question("計算をクリックして", items);
  assert.deepEqual(JSON.parse(q.text).controls, [
    { id: "c0", role: "button", name: "計算" },
  ]);
  assert.doesNotMatch(JSON.stringify(q), /private|@sabc|bounds/);
  assert.doesNotMatch(q.instructions, /計算/);
  assert.equal(
    parseAnswer({ choice: "c0", confidence: 0.84 }, 0.65, items),
    "agent",
  );
  assert.deepEqual(
    parseAnswer({ choice: "c0", confidence: 0.99 }, 0.65, items),
    { control: items[0] },
  );
  for (const choice of ["c1", "@sabc:e1", "c00"])
    assert.throws(() => parseAnswer({ choice, confidence: 1 }, 0.65, items));
});
test("one decision emits a scoped computer click only with consent and a stable window", async () => {
  class Offline extends Model {
    override updateConfig() {}
    override getConfig() {
      return {};
    }
    override async *stream(): AsyncIterable<ModelStreamEvent> {
      throw Error("unexpected inference");
    }
  }
  const calls: unknown[] = [];
  const agent = new Agent({
    model: new Offline(),
    plugins: [observationPlugin],
    tools: [
      tool({
        name: "computer",
        description: "fixture",
        inputSchema: z.object({ commands: z.array(z.unknown()) }),
        callback: async (input) => {
          calls.push(input);
          return { results: [{ ok: true }] };
        },
      }),
    ],
    printer: false,
  });
  const spoken: string[] = [];
  class Speaker extends SpeechOutput {
    override warm() {}
    override speak(text: string) {
      spoken.push(text);
    }
  }
  const text = "खोजें पर क्लिक करो";
  for (const mode of ["off", "no foreground", "switched", "enabled"]) {
    let scans = 0,
      decisions = 0,
      reads = 0;
    const items = candidates(snapshot(button("खोजें")), w);
    let sent: readonly Control[] = [];
    const voice = new VoiceInteraction(
      {
        speechMode: "progress",
        readback: true,
        controls: mode !== "off",
        foreground: mode !== "no foreground",
      },
      () => {},
      {
        speech: new Speaker(),
        window: new WindowObservation(async () =>
          ++reads === 2 && mode === "switched" ? { ...w, id: "w2" } : w,
        ),
        scan: async () => {
          scans++;
          return items;
        },
        decide: async (_, __, controls = []) => {
          decisions++;
          sent = controls;
          return controls.length ? { control: controls[0]! } : "agent";
        },
      },
    );
    voice.event({ type: "speech", text: "" });
    await new Promise((r) => setImmediate(r));
    voice.event({ type: "quiet", text: "" });
    await new Promise((r) => setImmediate(r));
    await voice.event({ type: "final", text });
    assert.equal(decisions, 1);
    assert.equal(scans, mode === "off" || mode === "no foreground" ? 0 : 1);
    assert.equal(sent.length, mode === "enabled" ? 1 : 0);
    if (mode === "enabled") {
      for await (const event of agent.stream(voice.prompt(text, agent).text)) {
        if (
          event.type === "beforeToolsEvent" ||
          event.type === "agentResultEvent"
        )
          voice.output(event);
        if (event.type === "agentResultEvent")
          assert.match(event.result.toString(), /Command sent/);
      }
      assert.deepEqual(spoken, []);
    }
    voice.stop();
  }
  assert.deepEqual(calls, [
    { commands: [{ command: "click", args: { ref_id: "@sabc:e1" } }] },
  ]);
});
