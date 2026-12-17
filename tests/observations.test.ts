import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  Agent,
  Model,
  Message,
  TextBlock,
  ImageBlock,
  JsonBlock,
  ToolUseBlock,
  ToolResultBlock,
  tool,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { z } from "zod";
import { changedRegions } from "../src/core/vision/regions.js";
import { guardedBatches } from "../src/core/voice/action-gate.js";
import {
  projectObservations,
  rememberFrame,
  observationPlugin,
  snapshotEdit,
} from "../src/core/agent/observations.js";
import {
  browserActivity,
  voiceShortcut,
  browserShortcut,
} from "../src/core/agent/browser-shortcut.js";

test("regional comparison handles a caret, small edits, status bar and navigation", () => {
  const w = 1200,
    h = 800;
  const before = Buffer.alloc(w * h * 4),
    after = Buffer.from(before);
  const compare = () => changedRegions(before, after, w, h);
  assert.deepEqual(compare(), []);
  for (let y = 15; y < 32; y++) after[(w * y + 10) * 4] = 255;
  assert.deepEqual(compare(), []);
  after[(w * 30 + 350) * 4] = 255;
  after[(w * 789 + 10) * 4] = 255;
  const changes = compare();
  assert.ok(Array.isArray(changes) && changes.length === 2);
  assert.equal(changes[0]?.y, 0);
  assert.equal(changes[1]!.height + changes[1]!.y, h);
  after.fill(255);
  assert.equal(compare(), "full");
  assert.equal(changedRegions(before, after, 5, 8), "full");
});

test("voice images collapse only with their anchor in context and original history stays intact", () => {
  const agent = {},
    id = randomUUID();
  function frame(key: string, patch?: Parameters<typeof rememberFrame>[2]) {
    const marker = rememberFrame(agent, key, patch);
    return new Message({
      role: "user",
      content: [
        new TextBlock("read" + marker + "\n[Focused window at speech time.]"),
        new ImageBlock({
          format: "jpeg",
          source: { bytes: Buffer.from("full") },
        }),
      ],
    });
  }
  const base = frame(id);
  const patch = { base: id, width: 800, height: 500, crops: [] };
  const same = frame(randomUUID(), patch);
  const images = (m: Message[]) =>
    projectObservations(m, agent).flatMap((x) =>
      x.content.filter((b) => b.type === "imageBlock"),
    );
  assert.equal(images([base, same]).length, 1);
  const update = frame(randomUUID(), {
    ...patch,
    crops: [
      {
        rect: { x: 0, y: 0, width: 44, height: 50 },
        bytes: Buffer.from("crop"),
      },
    ],
  });
  const history = [base, same, update],
    saved = JSON.stringify(history);
  assert.equal(images(history).length, 2);
  assert.match(
    JSON.stringify(projectObservations(history, agent)),
    /Changed area/,
  );
  assert.doesNotMatch(
    JSON.stringify(projectObservations([update], agent)),
    /Changed area/,
  );
  assert.equal(images([update])[0], update.content[1]);
  assert.equal(JSON.stringify(history), saved);
  const typed = new Message({
    role: "user",
    content: [
      new ImageBlock({
        format: "jpeg",
        source: { bytes: Buffer.from("private") },
      }),
    ],
  });
  assert.equal(images([...history, typed]).length, 3);
});

test("browser edits are relative to a complete snapshot and preserve fresh refs", () => {
  const a = Array.from(
    { length: 100 },
    (_, i) => "button item " + i + " ref=e" + i,
  );
  const b = [...a];
  b.splice(5, 2, "link Docs ref=e102");
  const edit = snapshotEdit(a.join("\n"), b.join("\n"));
  assert.ok(edit && typeof edit !== "string");
  assert.deepEqual(
    [
      ...a.slice(0, edit.keepFirstLines),
      ...edit.replaceMiddleWith,
      ...a.slice(a.length - edit.keepLastLines),
    ],
    b,
  );
  assert.equal(snapshotEdit("home", "docs"), undefined);
  assert.deepEqual(
    guardedBatches(
      ["click", "snapshot", "type", "click", "snapshot"],
      (c) => c === "snapshot",
    ),
    [["click", "snapshot"], ["type"], ["click", "snapshot"]],
  );
});

test("project only matching browser and computer observations, leave successful and failed actions intact", () => {
  const messages: Message[] = [];
  function add(
    name: string,
    session: string,
    json: ConstructorParameters<typeof JsonBlock>[0]["json"],
  ) {
    const toolUseId = randomUUID();
    messages.push(
      new Message({
        role: "assistant",
        content: [new ToolUseBlock({ toolUseId, name, input: { session } })],
      }),
      new Message({
        role: "user",
        content: [
          new ToolResultBlock({
            toolUseId,
            status: "success",
            content: [new JsonBlock({ json })],
          }),
        ],
      }),
    );
  }
  for (const session of ["a", "a", "b"])
    add("browser", session, {
      $value: [{ snapshot: "hello ".repeat(90) }, { error: "no target" }],
    });
  for (const id of ["sfirst", "ssecond"])
    add("computer", "desk", {
      session: "desk",
      results: [
        {
          ok: true,
          command: "snapshot",
          data: {
            tree: { ref_id: "@" + id + ":e1", name: "edit ".repeat(100) },
          },
        },
      ],
    });
  const projected = JSON.stringify(projectObservations(messages, {}));
  assert.equal(projected.match(/snapshotEdit/g)?.length, 1);
  assert.equal(projected.match(/no target/g)?.length, 3);
  assert.doesNotMatch(projected, /@sfirst/);
  assert.match(projected, /@ssecond/);
  assert.match(JSON.stringify(messages), /@sfirst/);
});

test("exact spoken scroll executes via SDK tools with no remote call, only for a unique recent session", async () => {
  class Offline extends Model {
    override updateConfig() {}
    override getConfig() {
      return {};
    }
    override async *stream(): AsyncIterable<ModelStreamEvent> {
      throw Error("unexpected model request");
    }
  }
  const calls: unknown[] = [];
  const browser = tool({
    name: "browser",
    description: "test",
    inputSchema: z.object({
      session: z.string(),
      reuse: z.boolean(),
      commands: z.array(z.array(z.string())),
    }),
    callback: async (input) => {
      calls.push(input);
      return [{ success: true }];
    },
  });
  const agent = new Agent({
    model: new Offline(),
    plugins: [observationPlugin],
    tools: [browser],
    printer: false,
  });
  const phrase = "向下滚动",
    text = phrase + "\n[Voice input.]";
  browserActivity(agent, "demo", true);
  voiceShortcut(agent, phrase, "down");
  const answer = await agent.invoke(text);
  assert.match(answer.toString(), /Scroll command sent/);
  assert.deepEqual(calls, [
    { session: "demo", reuse: true, commands: [["scroll", "down"]] },
  ]);
  const input = [new Message({ role: "user", content: [new TextBlock(text)] })];
  assert.equal(browserShortcut(agent, input, true), undefined);
  voiceShortcut(agent, phrase, "down");
  assert.equal(browserShortcut(agent, input, false), undefined);
  browserActivity(agent, "another", true);
  voiceShortcut(agent, phrase, "down");
  assert.equal(browserShortcut(agent, input, true), undefined);
});

test("desktop value edits retain the previous text and never reuse superseded action refs", () => {
  const messages: Message[] = [];
  for (const [id, value] of [
    ["s1", "old note"],
    ["s2", "new note"],
  ] as const) {
    messages.push(
      new Message({
        role: "assistant",
        content: [
          new ToolUseBlock({
            toolUseId: id,
            name: "computer",
            input: { session: "desk" },
          }),
        ],
      }),
    );
    const tree = {
      name: "document",
      description: "some details ".repeat(35),
      ref_id: "@" + id + ":e1",
      value,
    };
    messages.push(
      new Message({
        role: "user",
        content: [
          new ToolResultBlock({
            toolUseId: id,
            status: "success",
            content: [
              new JsonBlock({
                json: {
                  session: "desk",
                  results: [
                    {
                      command: "snapshot",
                      ok: true,
                      data: { window: "note", tree },
                    },
                  ],
                },
              }),
            ],
          }),
        ],
      }),
    );
  }
  const projected = JSON.stringify(projectObservations(messages, {}));
  assert.match(projected, /previousValues/);
  assert.match(projected, /old note/);
  assert.match(projected, /new note/);
  assert.doesNotMatch(projected, /@s1:/);
  assert.match(projected, /@s2:/);
});
