import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  Agent,
  AfterInvocationEvent,
  Model,
  tool,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import { z } from "zod";
import { Config } from "../src/core/config.js";
import { registerPromptSuggestions } from "../src/core/suggestions/prompt.js";
import {
  loadConfigState,
  saveConfigGeneral,
} from "../src/vscode/src/settings-document.js";

class Fixture extends Model {
  calls: { messages: Message[]; options?: StreamOptions }[] = [];
  answer = JSON.stringify({ suggestion: "Run the tests" });
  stall = false;
  getConfig() {
    return {};
  }
  updateConfig() {}
  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.calls.push({ messages, options });
    if (this.stall)
      await new Promise<void>((resolve) =>
        options?.cancelSignal?.addEventListener("abort", () => resolve()),
      );
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (this.answer === "tool") {
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: "write", toolUseId: "one" },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: "{}" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
      return;
    }
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: this.answer },
    };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  }
}
function setup() {
  const main = new Fixture(),
    simple = new Fixture(),
    full = new Fixture();
  main.answer = "Added the feature";
  let writes = 0;
  const agent = new Agent({
    model: main,
    systemPrompt: "Main policy",
    printer: false,
    tools: [
      tool({
        name: "write",
        description: "Write",
        inputSchema: z.object({}),
        callback: () => String(++writes),
      }),
    ],
  });
  const service = registerPromptSuggestions(agent, {
    simple: async () => simple,
    full: async () => full,
  });
  return { agent, main, simple, full, service, writes: () => writes };
}

test("suggestions default to simple, update live, and survive other general settings edits", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-suggestions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "config.json");
  const config = new Config(path);
  assert.equal(config.suggestions, "simple");
  new Config(path).update({ suggestions: "off" });
  assert.equal(config.readSuggestions(), "off");
  const general = {
    appName: "Hooman",
    reasoning: "full" as const,
    compactionKeep: "5",
    compactionRatio: "0.75",
  };
  const saved = saveConfigGeneral("{}", {
    ...general,
    suggestions: "full",
  });
  assert.equal(
    loadConfigState(path, saveConfigGeneral(saved, general)).suggestions,
    "full",
  );
  assert.equal(loadConfigState(path, "{}").suggestions, "simple");
});

test("only final results are offered and a simple completion is bounded, private and tool-free", async () => {
  const { agent, main, simple, full, service } = setup();
  let passes = 0;
  agent.addHook(AfterInvocationEvent, (e) => {
    if (++passes === 1) e.resume = "Please continue";
  });
  await agent.invoke("Do the work" + ".".repeat(6000));
  assert.equal(main.calls.length, 2);
  assert.equal(simple.calls.length, 0);
  const before = JSON.stringify(agent.messages);
  const id = service.id!;
  assert.ok(id);
  assert.equal(await service.request(id, "simple"), "Run the tests");
  assert.equal(await service.request(id, "simple"), undefined);
  assert.equal(simple.calls.length, 1);
  const call = simple.calls[0]!;
  assert.equal(call.options?.toolSpecs, undefined);
  assert.ok(call.options?.structuredOutputSchema);
  assert.doesNotMatch(String(call.options?.systemPrompt), /Main policy/);
  assert.match(JSON.stringify(call.messages), /Added the feature/);
  assert.ok(JSON.stringify(call.messages).length < 3600);
  assert.equal(full.calls.length, 0);
  assert.equal(JSON.stringify(agent.messages), before);
});

test("full keeps the effective prefix and never executes a sampled tool", async () => {
  const { agent, main, full, service, writes } = setup();
  await agent.invoke("Earlier exchange");
  await agent.invoke("Finish it");
  const before = JSON.stringify(agent.messages);
  const last = main.calls.at(-1)!;
  full.answer = "tool";
  assert.equal(await service.request(service.id!, "full"), undefined);
  const sample = full.calls[0]!;
  assert.deepEqual(sample.messages.slice(0, -2), last.messages);
  assert.deepEqual(sample.options?.systemPrompt, last.options?.systemPrompt);
  assert.deepEqual(sample.options?.toolSpecs, last.options?.toolSpecs);
  assert.ok(sample.options?.structuredOutputSchema);
  assert.match(JSON.stringify(sample.messages.at(-2)), /Added the feature/);
  assert.equal(writes(), 0);
  assert.equal(main.calls.length, 2);
  assert.equal(JSON.stringify(agent.messages), before);
});

test("off, stale responses and new turns cannot inject a prediction", async () => {
  const { agent, simple, service } = setup();
  await agent.invoke("First");
  const id = service.id!;
  assert.equal(await service.request(id, "off"), undefined);
  await agent.invoke("Second");
  assert.equal(await service.request(id, "simple"), undefined);
  assert.equal(simple.calls.length, 0);
  simple.stall = true;
  const pending = service.request(service.id!, "simple");
  await new Promise((resolve) => setImmediate(resolve));
  await agent.invoke("Third");
  assert.equal(await pending, undefined);
  assert.equal(simple.calls[0]?.options?.cancelSignal?.aborted, true);
});

test("only a complete, schema-valid suggestion can reach the draft, with no retries", async () => {
  const { agent, simple, full, service } = setup();
  await agent.invoke("First");
  assert.equal(await service.request(service.id!, "full"), "Run the tests");
  const invalid = [
    "Run the tests",
    full.answer + " extra prose",
    full.answer.slice(0, -1),
    JSON.stringify({ suggestion: "Run it", extra: true }),
    ...[
      null,
      false,
      "",
      " Run it ",
      "Run\nmore",
      "/exit",
      "!ls",
      "x".repeat(161),
      "\u001b[0mhi",
      "User: yes",
      "Use token=abc",
    ].map((suggestion) => JSON.stringify({ suggestion })),
  ];
  for (const answer of invalid) {
    await agent.invoke("Next");
    simple.answer = answer;
    assert.equal(
      await service.request(service.id!, "simple"),
      undefined,
      answer,
    );
  }
  assert.equal(simple.calls.length, invalid.length);
});
