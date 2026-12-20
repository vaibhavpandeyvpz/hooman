import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  Message,
  TextBlock,
  ToolResultBlock,
  ToolUseBlock,
} from "@strands-agents/sdk";
import { toAdditiveUsage } from "../src/core/utils/usage.js";
import {
  modelContextWindow,
  releaseModelContext,
} from "../src/core/models/index.js";
import { create } from "../src/core/models/llama-cpp/index.js";
import { addWindowsCudaRuntime } from "../src/core/models/llama-cpp/windows-cuda.js";
import { generateSessionTitle } from "../src/core/sessions/generate-title.js";
import {
  LlamaCppProviderOptionsSchema,
  LlmOptionsSchema,
} from "../src/core/models/types.js";
import * as binding from "./fixtures/llama-cpp.js";

function mockLlama(t: TestContext) {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "node-llama-cpp") {
        return {
          shortCircuit: true,
          url: new URL("./fixtures/llama-cpp.ts", import.meta.url).href,
        };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
}

test("Windows CUDA discovery requires a complete runtime and preserves PATH order", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-cuda-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const toolkit = join(dir, "bin", "x64");
  const env = { PATH: "existing", CUDA_PATH: dir };
  await writeFile(join(dir, "cudart64_13.dll"), "");
  addWindowsCudaRuntime(env, dir);
  assert.equal(env.PATH, "existing");
  await writeFile(join(dir, "cublas64_13.dll"), "");
  await writeFile(join(dir, "cublasLt64_13.dll"), "");
  addWindowsCudaRuntime(env, dir);
  addWindowsCudaRuntime(env, dir);
  assert.equal(env.PATH, ["existing", dir].join(delimiter));
  await mkdir(toolkit, { recursive: true });
  for (const dll of [
    "cudart64_13.dll",
    "cublas64_13.dll",
    "cublasLt64_13.dll",
  ]) {
    await writeFile(join(toolkit, dll), "");
  }
  env.PATH = "existing";
  addWindowsCudaRuntime(env, dir);
  assert.equal(env.PATH, ["existing", toolkit].join(delimiter));
});

test("llama.cpp model options override provider defaults, including zero and false", () => {
  const provider = LlamaCppProviderOptionsSchema.parse({
    gpuLayers: 99,
    flashAttention: true,
    context: 262144,
  });
  const options = LlmOptionsSchema.parse({
    model: "local.gguf",
    gpuLayers: 0,
    flashAttention: false,
    context: 32768,
  });
  const config = create(provider, options).getConfig();
  assert.equal(config.effort, undefined);
  assert.equal(config.gpuLayers, 0);
  assert.equal(config.flashAttention, false);
  assert.equal(config.context, 32768);
  assert.throws(() => LlamaCppProviderOptionsSchema.parse({ gpuLayers: -1 }));
  assert.throws(() =>
    LlamaCppProviderOptionsSchema.parse({ contextSize: 8192 }),
  );
  assert.throws(() =>
    LlmOptionsSchema.parse({ ...options, flashAttention: "on" }),
  );
});

test("llama.cpp reuses the allocated window and releases it when settings change", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-context-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "test.gguf");
  await writeFile(file, "");
  mockLlama(t);
  const model = create(
    { gpuLayers: 99, flashAttention: true },
    { model: file, context: 262144 },
    "medium",
  );
  // Stop at the first event, after initialization and before generation.
  async function start() {
    for await (const event of model.stream([])) {
      assert.equal(event.type, "modelMessageStartEvent");
      return;
    }
    assert.fail("No stream start");
  }
  await Promise.all([start(), start()]);
  model.updateConfig({ contextWindowLimit: 262144 });
  await start();
  assert.equal(binding.liveContexts, 1);
  assert.equal(binding.allocations.length, 2);
  assert.deepEqual(binding.allocations[0], {
    contextSize: 262144,
    failedCreationRemedy: false,
    flashAttention: true,
  });
  assert.deepEqual(binding.allocations[1], {
    contextSize: { max: 262144 },
    batchSize: 128,
    failedCreationRemedy: false,
    flashAttention: true,
  });
  assert.equal(modelContextWindow(model, 262144), 92672);
  assert.equal(await generateSessionTitle(model, "Hi"), "Greeting");
  assert.deepEqual(binding.titleCalls, [
    {
      wrapper: {
        customWrapperSettings: {
          qwen: { thoughts: "discourage" },
          gemma4: { reasoning: false },
          harmony: { reasoningEffort: "low" },
        },
      },
      budgets: { thoughtTokens: 0 },
      maxTokens: 64,
    },
  ]);
  assert.equal(model.getConfig().effort, "medium");
  await start();
  assert.equal(binding.allocations.length, 2);
  const turn = async () => {
    const messages = [
      new Message({ role: "user", content: [new TextBlock("Hi")] }),
    ];
    for await (const event of model.stream(messages, {
      systemPrompt: "System",
    })) {
      if (event.type === "modelMetadataEvent") return event.usage;
    }
    assert.fail("Missing usage");
  };
  // Omission and explicit false both disable reuse, even on a warm context.
  await turn();
  assert.equal((await turn())?.cacheReadInputTokens, undefined);
  assert.equal(binding.preloads.length, 0);
  assert.equal(binding.checkpoints, 0);
  model.updateConfig({ promptCache: true });
  assert.equal((await turn())?.inputTokens, 110);
  const warm = await turn();
  assert.ok(warm);
  assert.equal(warm.inputTokens, 110);
  assert.equal(warm.cacheReadInputTokens, 100);
  assert.equal(toAdditiveUsage(warm, model).inputTokens, 10);
  assert.deepEqual(binding.preloads[0], [
    [{ type: "system", text: "System" }],
    0,
  ]);
  assert.equal(binding.checkpoints, 2);
  model.updateConfig({ promptCache: false });
  assert.equal((await turn())?.cacheReadInputTokens, undefined);
  assert.equal(binding.checkpoints, 2);
  model.updateConfig({ context: 65536, flashAttention: false });
  await start();
  assert.equal(binding.liveContexts, 1);
  assert.deepEqual(binding.loads, [99]);
  assert.equal(binding.allocations.length, 4);
  model.updateConfig({ context: 32768 });
  await assert.rejects(start(), /Unsupported backend/);
  assert.equal(binding.allocations.length, 5);
  assert.equal(binding.liveContexts, 0);

  // A title failure and the main chat share one allocation attempt pair.
  model.updateConfig({ context: 8192 });
  assert.equal(await generateSessionTitle(model, "Hi"), null);
  await assert.rejects(start(), /Estimated window failed/);
  assert.deepEqual(binding.allocations.slice(5), [
    { contextSize: 8192, failedCreationRemedy: false, flashAttention: false },
    {
      contextSize: { max: 8192 },
      batchSize: 128,
      failedCreationRemedy: false,
      flashAttention: false,
    },
  ]);
  // A later prompt may retry once memory becomes available.
  await assert.rejects(start(), /Estimated window failed/);
  assert.equal(binding.allocations.length, 9);

  // With no explicit size the first attempt is already an estimate.
  model.updateConfig({ context: undefined });
  await assert.rejects(start(), /Failed to create context/);
  assert.deepEqual(binding.allocations.slice(9), [
    {
      contextSize: undefined,
      failedCreationRemedy: false,
      flashAttention: false,
    },
  ]);
  model.updateConfig({ context: 16384, gpuLayers: 0 });
  await start();
  assert.deepEqual(binding.loads, [99, 0]);
  assert.equal(modelContextWindow(model, 262144), 16384);
  await releaseModelContext(model);
  assert.equal(binding.liveContexts, 0);
});

test("llama.cpp assigns distinct call IDs and separates sequential tool results from parallel ones", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-llama-tools-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "tools.gguf");
  await writeFile(file, "");
  mockLlama(t);
  const model = create({}, { model: file, context: 16384 });
  t.after(() => releaseModelContext(model));
  const generate = t.mock.method(
    binding.LlamaChat.prototype,
    "generateResponse",
    async () => ({
      functionCalls: [
        { functionName: "shell", params: { command: "node -v" } },
      ],
      response: "",
      metadata: { stopReason: "functionCalls" },
    }),
  );
  const history = [
    new Message({ role: "user", content: [new TextBlock("Check Node")] }),
  ];
  const ids: string[] = [];
  for (const batch of [["a", "b"], ["c"], []]) {
    for await (const event of model.stream(history)) {
      if (
        event.type === "modelContentBlockStartEvent" &&
        event.start?.type === "toolUseStart"
      )
        ids.push(event.start.toolUseId);
    }
    if (batch.length)
      history.push(
        new Message({
          role: "assistant",
          content: batch.map(
            (toolUseId) =>
              new ToolUseBlock({
                toolUseId,
                name: "shell",
                input: { command: toolUseId },
              }),
          ),
        }),
        new Message({
          role: "user",
          content: batch.map(
            (toolUseId) =>
              new ToolResultBlock({
                toolUseId,
                status: "success",
                content: [new TextBlock(toolUseId)],
              }),
          ),
        }),
      );
  }
  assert.equal(new Set(ids).size, 3);
  const input = generate.mock.calls[2]!.arguments[0] as {
    response?: { startsNewChunk?: boolean; result: string }[];
  }[];
  assert.deepEqual(
    input.at(-1)?.response?.map((call) => [call.result, !!call.startsNewChunk]),
    [
      ["a", true],
      ["b", false],
      ["c", true],
    ],
  );
});

test("llama.cpp checkpoints long user text before transient instructions on hybrid models", async (t) => {
  mockLlama(t);
  const dir = await mkdtemp(join(tmpdir(), "hooman-llama-prefix-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "hybrid.gguf");
  await writeFile(file, "");
  const model = create(
    { promptCache: true },
    { model: file, context: 16384 },
    "medium",
  );
  t.after(() => releaseModelContext(model));
  const preload = t.mock.method(
    binding.LlamaChat.prototype,
    "loadChatAndCompleteUserMessage",
  );
  const generate = t.mock.method(
    binding.LlamaChat.prototype,
    "generateResponse",
  );
  const text = "row\n".repeat(1024);
  const messages = [
    new Message({
      role: "user",
      content: [text, "Find row 4", "Session mode", "Current time"].map(
        (s) => new TextBlock(s),
      ),
    }),
  ];
  const turn = async () => {
    for await (const event of model.stream(messages, {
      systemPrompt: "System",
      dynamicTrailingBlocks: 2,
    })) {
      if (event.type === "modelMetadataEvent") return;
    }
    assert.fail("Missing metadata");
  };
  const before = binding.checkpoints;
  await turn();
  assert.equal(binding.checkpoints - before, 2);
  const [history, options] = preload.mock.calls[1]!.arguments;
  assert.deepEqual(history, [{ type: "system", text: "System" }]);
  assert.equal(options.maxTokens, 0);
  assert.equal(options.initialUserPrompt, text + "\nFind row 4");
  assert.deepEqual(generate.mock.calls[0]!.arguments[0], [
    ...history,
    { type: "user", text: text + "\nFind row 4\nSession mode\nCurrent time" },
    { type: "model", response: [] },
  ]);

  model.updateConfig({ promptCache: false });
  await turn();
  assert.equal(preload.mock.calls.length, 2);
  model.updateConfig({ promptCache: true });
  const chat = generate.mock.calls[0]!.this;
  assert.ok(chat instanceof binding.LlamaChat);
  chat.sequence.needsCheckpoints = false;
  await turn();
  assert.equal(preload.mock.calls.length, 2);
});
