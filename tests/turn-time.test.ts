import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  Agent,
  Model,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import { createPromptCachePlugin } from "../src/core/agent/prompt-cache-plugin.js";
import { createSessionModePromptPlugin } from "../src/core/agent/session-mode-plugin.js";
import { createTurnTimePlugin } from "../src/core/agent/turn-time-plugin.js";
import { LlmProvider } from "../src/core/models/types.js";
import { System } from "../src/core/prompts/system.js";
import { SessionConfig } from "../src/core/session-config.js";
import { createTimeTools } from "../src/core/tools/time.js";

class Capture extends Model {
  readonly calls: { messages: Message[]; options?: StreamOptions }[] = [];
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.calls.push({ messages, options });
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: "OK" },
    };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  }
}

const localTime = () =>
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date());

test("the clock changes only in user-turn context across providers", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-time-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 4, 8, 15) });
  const path = join(dir, "config.json");
  const instructions = join(dir, "instructions.md");
  for (const provider of Object.values(LlmProvider)) {
    await writeFile(
      path,
      JSON.stringify({
        name: "Hooman",
        providers: [{ name: "Test", provider, options: {} }],
        llms: [{ name: "Test", provider: "Test", options: { model: "test" } }],
      }),
    );
    const config = new SessionConfig(path);
    const first = new System(instructions, config);
    await first.reload();
    const model = new Capture();
    const agent = new Agent({
      model,
      printer: false,
      tools: createTimeTools(),
      systemPrompt: first.content,
      plugins: [
        createSessionModePromptPlugin(),
        createTurnTimePlugin(),
        createPromptCachePlugin({ getProvider: () => config.llm.provider }),
      ],
    });
    const before = localTime();
    await agent.invoke("First");
    t.mock.timers.tick(86400000);
    const after = localTime();
    await agent.invoke("Second");
    const second = new System(instructions, config);
    await second.reload();
    assert.equal(first.content, second.content, provider);
    assert.ok(!first.content.includes(before), provider);
    const [a, b] = model.calls;
    assert.deepEqual(
      a.options?.systemPrompt,
      b.options?.systemPrompt,
      provider,
    );
    assert.deepEqual(a.options?.toolSpecs, b.options?.toolSpecs, provider);
    assert.ok(
      a.options?.toolSpecs?.some((tool) => tool.name === "get_current_time"),
    );
    const explicit =
      provider === LlmProvider.Bedrock || provider === LlmProvider.Anthropic;
    for (const [call, time] of [
      [a, before],
      [b, after],
    ] as const) {
      const content = call.messages.at(-1)!.content;
      const stamp = content.at(-1);
      assert.ok(
        stamp?.type === "textBlock" && stamp.text.includes(time),
        provider,
      );
      assert.equal(call.options?.dynamicTrailingBlocks, 2, provider);
      assert.equal(
        content.findIndex((block) => block.type === "cachePointBlock"),
        explicit ? 1 : -1,
        provider,
      );
      if (explicit) {
        const system = call.options?.systemPrompt;
        assert.ok(
          Array.isArray(system) && system.at(-1)?.type === "cachePointBlock",
          provider,
        );
      }
    }
    assert.equal(JSON.stringify(b.messages).includes(before), false, provider);
    assert.deepEqual(
      b.messages[0].toJSON().content,
      [{ text: "First" }],
      provider,
    );
  }
});

test("a tool result does not get a second clock injection", async () => {
  class AskTime extends Capture {
    override async *stream(
      messages: Message[],
      options?: StreamOptions,
    ): AsyncIterable<ModelStreamEvent> {
      if (this.calls.length) {
        yield* super.stream(messages, options);
        return;
      }
      this.calls.push({ messages, options });
      yield { type: "modelMessageStartEvent", role: "assistant" };
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: "get_current_time",
          toolUseId: "clock",
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: "{}" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
    }
  }
  const model = new AskTime();
  const agent = new Agent({
    model,
    printer: false,
    tools: createTimeTools(),
    plugins: [createTurnTimePlugin()],
  });
  await agent.invoke("What time is it?");
  assert.equal(model.calls.length, 2);
  const result = model.calls[1].messages.at(-1)!.content;
  assert.equal(result.length, 1);
  assert.ok(
    result[0].type === "toolResultBlock" && result[0].status === "success",
  );
  const clocks = agent.messages.flatMap((m) =>
    m.content.filter(
      (b) =>
        b.type === "injectedBlock" && b.injected.source === "hooman:turn-time",
    ),
  );
  assert.equal(clocks.length, 1);
});
