import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContentBlock } from "@agentclientprotocol/sdk";
import {
  Agent,
  BeforeToolsEvent,
  Model,
  type Message,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { acpPromptToContentBlocks } from "../src/acp/prompt-invoke.js";
import {
  ChatTurnSteeringController,
  createChatTurnSteeringIntervention,
} from "../src/core/agent/turn-steering.js";

const image = {
  type: "image",
  mimeType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZioAAAAASUVORK5CYII=",
} satisfies ContentBlock;

const vision = {
  modality: { text: true, image: true, pdf: false, audio: false, video: false },
};

class RecordingModel extends Model {
  readonly calls: Message[][] = [];

  constructor(
    private readonly firstStop: "endTurn" | "toolUse",
    private readonly onFirstCall: () => void = () => {},
  ) {
    super();
  }

  override getConfig() {
    return {};
  }

  override updateConfig() {}

  override async *stream(messages: Message[]): AsyncIterable<ModelStreamEvent> {
    this.calls.push([...messages]);
    const first = this.calls.length === 1;
    if (first) this.onFirstCall();
    const stopReason = first ? this.firstStop : "endTurn";
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (stopReason === "toolUse") {
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: "example", toolUseId: "call-1" },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: "{}" },
      };
    } else {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Done" },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason };
  }
}

function assertImage(message: Message | undefined) {
  assert.equal(message?.role, "user");
  const block = message?.content.find((part) => part.type === "imageBlock");
  assert.equal(block?.format, "png");
  assert.ok(block && "bytes" in block.source);
  assert.deepEqual(
    block.source.bytes,
    new Uint8Array(Buffer.from(image.data, "base64")),
  );
}

test("only approved steering can change the goal", async () => {
  const steering = new ChatTurnSteeringController();
  const goals: string[] = [];
  steering.bindGoals((goal) => goals.push(goal), true);
  steering.queue([
    { text: "/goal Accepted", attachments: ["sample.txt"] },
    { text: "/goal Denied", attachments: [] },
  ]);
  assert.deepEqual(goals, []);
  const message = await steering.drainApproved(async (blocks) => {
    if (JSON.stringify(blocks).includes("Denied")) throw new Error("Denied");
    return [];
  });
  assert.deepEqual(goals, ["Accepted"]);
  assert.match(JSON.stringify(message), /sample.txt/);
  assert.doesNotMatch(JSON.stringify(message), /Denied/);
});

test("steering with text and an image retries a finishing turn with both blocks", async () => {
  const steering = new ChatTurnSteeringController();
  const model = new RecordingModel("endTurn", () => {
    steering.queueContent(
      acpPromptToContentBlocks(
        [{ type: "text", text: "Look at this screenshot" }, image],
        vision,
      ),
    );
  });
  const agent = new Agent({
    model,
    printer: false,
    interventions: [createChatTurnSteeringIntervention(steering)],
  });

  await agent.invoke("Start working");

  assert.equal(model.calls.length, 2);
  const message = model.calls[1]?.at(-1);
  assertImage(message);
  assert.ok(
    message?.content.some(
      (part) =>
        part.type === "textBlock" &&
        part.text.includes("Look at this screenshot"),
    ),
  );
  assert.equal(steering.hasPending, false);
});

test("image-only steering at the tool boundary arrives after the tool result", async () => {
  const steering = new ChatTurnSteeringController();
  const model = new RecordingModel("toolUse");
  const agent = new Agent({
    model,
    printer: false,
    interventions: [createChatTurnSteeringIntervention(steering)],
  });
  agent.addHook(BeforeToolsEvent, () => {
    steering.queueContent(acpPromptToContentBlocks([image], vision));
  });

  await agent.invoke("Start working");

  assert.equal(model.calls.length, 2);
  const messages = model.calls[1];
  assert.ok(
    messages?.at(-2)?.content.some((block) => block.type === "toolResultBlock"),
  );
  assertImage(messages?.at(-1));
  assert.equal(steering.hasPending, false);
});
