import { CachePointBlock, ToolUseBlock } from "@strands-agents/sdk";
import {
  initPrompt,
  skillCommandPrompt,
  commandText,
} from "../src/core/prompts/commands.js";
import { appendSyntheticModeTransition } from "../src/core/tools/switch-mode.js";
import { attachmentPathToPromptBlocks } from "../src/core/utils/model-metadata.js";
import {
  acpDisplayText,
  acpPromptToContentBlocks,
} from "../src/acp/prompt-invoke.js";
import { snapshotTranscript } from "../src/core/sessions/transcript.js";
import assert from "node:assert/strict";
import test from "node:test";
import { ImageBlock, Message, TextBlock } from "@strands-agents/sdk";
import { replayConversationHistory } from "../src/acp/sessions/replay.js";
import {
  ChatTurnSteeringController,
  STEERING_PREFACE,
} from "../src/core/agent/turn-steering.js";
import { transcriptMessages } from "../src/core/sessions/transcript.js";
import { voicePrompt, voiceTranscript } from "../src/core/voice/prompt.js";
import { Vision } from "../src/core/vision/index.js";

test("voice history still strips instructions from earlier sessions", () => {
  assert.deepEqual(
    voiceTranscript(
      "Please repeat.\n[No current screenshot available.]\n[Voice input. Reply concisely in the user’s language. Report results after verifying them.]",
    ),
    { text: "Please repeat.", screenshot: false },
  );
});

function saved(message: Message) {
  return Message.fromJSON(JSON.parse(JSON.stringify(message)));
}

test("steered goals replay as slash commands, without internal instructions", () => {
  const steering = new ChatTurnSteeringController();
  const prompts = ["/goal First", "/goal Second"];
  steering.queue(prompts.map((text) => ({ text, attachments: [] })));
  const messages = [...transcriptMessages([saved(steering.drainMessage()!)])];
  assert.deepEqual(
    messages.map((m) => m.content),
    prompts.map((text) => [new TextBlock(text)]),
  );
});

test("reopening a saved steering batch shows separate original messages in CLI and ACP", async () => {
  const steering = new ChatTurnSteeringController();
  for (const text of ["Something.", "Close the calculator."]) {
    const prompt = voicePrompt(
      { text, at: Date.now() },
      undefined,
      new Vision(),
      true,
      false,
      true,
    );
    steering.queueContent([new TextBlock(prompt.text)]);
  }
  const message = saved(steering.drainMessage()!);
  const original = JSON.stringify(message);
  const expected = ["Something.", "Close the calculator."];
  assert.deepEqual(
    [...transcriptMessages([message])].map((m) => m.content),
    expected.map((text) => [new TextBlock(text)]),
  );
  const updates: Array<{ messageId: string; content: { text: string } }> = [];
  await replayConversationHistory(
    {
      notify: async (
        _method: unknown,
        { update }: { update: (typeof updates)[number] },
      ) => {
        updates.push(update);
      },
    } as unknown as Parameters<typeof replayConversationHistory>[0],
    "session",
    [message],
  );
  assert.deepEqual(
    updates.map((u) => u.content.text),
    expected,
  );
  assert.notEqual(updates[0]?.messageId, updates[1]?.messageId);
  assert.equal(JSON.stringify(message), original);
});

test("voice history hides generated window metadata and pixels, preserving typed media and numbering", () => {
  const image = new ImageBlock({
    format: "jpeg",
    source: { bytes: Buffer.from("pixels") },
  });
  const vision = new Vision();
  vision.current = () => true;
  const prompt = voicePrompt(
    {
      text: "Look here",
      at: Date.now(),
      window: { app: "Editor", title: "Private title", id: "one" },
      frame: {
        key: "one",
        at: Date.now(),
        bytes: Buffer.from("pixels"),
        compared: true,
      },
    },
    undefined,
    vision,
    true,
    true,
  );
  const voice = saved(
    new Message({ role: "user", content: [new TextBlock(prompt.text), image] }),
  );
  const typed = new Message({
    role: "user",
    content: [
      new TextBlock("1. Keep this\n[No current screenshot available.]"),
      image,
    ],
  });
  const quoted = new Message({
    role: "assistant",
    content: [new TextBlock(prompt.text)],
  });
  const literal = new Message({
    role: "user",
    content: [new TextBlock(STEERING_PREFACE)],
  });
  const messages = [...transcriptMessages([voice, typed, quoted, literal])];
  assert.deepEqual(messages[0]?.content, [new TextBlock("Look here")]);
  assert.deepEqual(messages[1]?.content, typed.content);
  assert.equal(messages[2], quoted);
  assert.deepEqual(messages[3]?.content, literal.content);
});

function snapshot(messages: Message[]) {
  return [
    ...snapshotTranscript(
      messages.map((m, index) => ({ ...m.toJSON(), index })),
    ),
  ];
}
function user(text: string) {
  return new Message({ role: "user", content: [new TextBlock(text)] });
}

test("commands retain arguments and ordinary text stays literal", () => {
  for (const [input, expected] of [
    [initPrompt(""), "/init"],
    [initPrompt("Focus on CI"), "/init Focus on CI"],
    [skillCommandPrompt("review-2", ""), "/review-2"],
    [skillCommandPrompt("review-2", "a\nb"), "/review-2 a\nb"],
    [
      'Run the "review-2" skill: my instructions',
      'Run the "review-2" skill: my instructions',
    ],
    [
      '{"path":"private","kind":"image","size_bytes":1,"format":"jpeg"}',
      '{"path":"private","kind":"image","size_bytes":1,"format":"jpeg"}',
    ],
  ] as const) {
    assert.equal(commandText(input), expected);
    const messages = [saved(user(input))];
    assert.deepEqual([...transcriptMessages(messages)][0]?.content, [
      new TextBlock(expected),
    ]);
    assert.equal(snapshot(messages)[0]?.text, expected);
  }
});

test("only matched synthetic mode exchanges disappear, without renumbering history", () => {
  const messages: Message[] = [];
  appendSyntheticModeTransition(
    { messages },
    {
      status: "ok",
      mode: "ask",
      previous_mode: "agent",
      already_active: false,
      reason: null,
      hint: "internal",
    },
  );
  messages.push(
    user("Switch the session to ask mode."),
    new Message({
      role: "assistant",
      content: [
        new ToolUseBlock({
          name: "switch_mode",
          toolUseId: "real",
          input: { mode: "ask" },
        }),
      ],
    }),
  );
  const replay = [...transcriptMessages(messages)];
  assert.deepEqual(replay, messages.slice(4));
  assert.deepEqual(snapshot(messages), [
    { role: "user", index: 4, text: "Switch the session to ask mode." },
  ]);
});

test("attachment cards survive ACP replay while labels replace serialized media in CLI and search", async () => {
  const blocks = attachmentPathToPromptBlocks({
    path: "/private/screens/demo.png",
    bytes: Buffer.from("pixels"),
    sizeBytes: 6,
    metadata: {
      modality: {
        image: true,
        text: true,
        audio: false,
        pdf: false,
        video: false,
      },
    },
  });
  const message = saved(
    new Message({
      role: "user",
      content: [
        new TextBlock("Review"),
        ...blocks,
        new CachePointBlock({ cacheType: "default" }),
      ],
    }),
  );
  const serialized = JSON.stringify(message);
  const [cli] = transcriptMessages([message], "labels");
  assert.deepEqual(cli?.content, [
    new TextBlock("Review"),
    new TextBlock("[attachment] demo.png"),
  ]);
  assert.equal(snapshot([message])[0]?.text, "Review\n[attachment] demo.png");
  const chunks: unknown[] = [];
  await replayConversationHistory(
    {
      notify: async (
        _: unknown,
        { update }: { update: { content: unknown } },
      ) => {
        chunks.push(update.content);
      },
    } as unknown as Parameters<typeof replayConversationHistory>[0],
    "test",
    [message],
  );
  assert.deepEqual(chunks, [
    { type: "text", text: "Review" },
    {
      type: "image",
      mimeType: "image/png",
      data: Buffer.from("pixels").toString("base64"),
    },
  ]);
  assert.equal(JSON.stringify(message), serialized);
});

test("inline ACP resources never spill into title or transcript text", () => {
  const prompt = [
    {
      type: "resource",
      resource: {
        uri: "file:///home/project/note.txt",
        mimeType: "text/plain",
        text: "private body",
      },
    },
  ] as const;
  const blocks = acpPromptToContentBlocks([...prompt]);
  assert.match(JSON.stringify(blocks), /private body/);
  assert.equal(acpDisplayText([...prompt]), "[attachment] note.txt");
  assert.equal(
    snapshot([new Message({ role: "user", content: blocks })])[0]?.text,
    "[attachment] note.txt",
  );
});

test("file links and fallback diagnostics stay concise across replay and search", () => {
  const [link] = acpPromptToContentBlocks([
    {
      type: "resource_link",
      name: "index.ts",
      uri: "file:///private/index.ts#L2-4",
    },
  ]);
  const blocks = attachmentPathToPromptBlocks({
    path: "/private/demo.png",
    bytes: Buffer.from("pixels"),
    sizeBytes: 6,
  });
  const msg = new Message({ role: "user", content: [link!, ...blocks] });
  const expected = [
    "[attachment] index.ts",
    "[attachment] demo.png · File content unavailable",
  ];
  assert.deepEqual(
    [...transcriptMessages([msg])][0]?.content,
    expected.map((text) => new TextBlock(text)),
  );
  assert.equal(snapshot([msg])[0]?.text, expected.join("\n"));
});
