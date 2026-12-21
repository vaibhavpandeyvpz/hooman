import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import {
  mkdtemp,
  rm,
  writeFile,
  stat,
  utimes,
  readFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent, Message, TextBlock, tool } from "@strands-agents/sdk";
import { calls, loads, MlexModel } from "./fixtures/mlx.js";
import { closingSignal, extractingMemory } from "../src/core/memory/runtime.js";
import {
  mlxSnapshotPath,
  pruneMlxSnapshots,
} from "../src/core/models/mlx/snapshots.js";
import { MlxProviderOptionsSchema } from "../src/core/models/types.js";
import { FlatFileStorage } from "../src/core/sessions/flat-file-storage.js";

async function setupMlx(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "hooman-mlx-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "config.json"), "{}");
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "mlex.js")
        return {
          shortCircuit: true,
          url: new URL("./fixtures/mlx.ts", import.meta.url).href,
        };
      if (
        specifier === "./support.js" &&
        context.parentURL?.includes("/models/mlx/")
      ) {
        return {
          shortCircuit: true,
          url: "data:text/javascript,export function mlxUnsupportedReason() {}",
        };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { create } = await import("../src/core/models/mlx/index.js");
  return { create, dir };
}

test("MLX uses separate session controls with shared weights", async (t) => {
  const { create, dir } = await setupMlx(t);
  const { releaseModelContext } = await import("../src/core/models/index.js");
  const session = { sessionsRoot: join(dir, "sessions"), sessionId: "one" };
  const promptCache = {
    maxBytes: 4096,
    ttl: 30,
    minTokens: 2,
    maxEntries: 3,
    persist: true,
  };
  const a = create({ promptCache }, { model: dir }, "high", session);
  const b = create(
    { promptCache: { ...promptCache, persist: false } },
    { model: dir },
    undefined,
    { ...session, sessionId: "two" },
  );
  const input = (text: string) => [
    new Message({ role: "user", content: [new TextBlock(text)] }),
  ];
  const run = async (model: typeof a) =>
    Array.fromAsync(model.stream(input("hi")));
  const { generateSessionTitle } =
    await import("../src/core/sessions/generate-title.js");
  const generate = t.mock.method(MlexModel.prototype, "generate");
  assert.equal(await generateSessionTitle(a, "Hi"), "done");
  assert.ok(a.hasContext);
  const titleCall = generate.mock.calls[0]!;
  const [messages, options] = titleCall.arguments;
  assert.equal(messages.length, 2);
  assert.match(messages[0]!.content, /session title generator/);
  assert.ok(messages[1]!.content.endsWith("Hi"));
  assert.equal(options.enableThinking, false);
  assert.equal(options.maxTokens, 64);
  assert.equal(options.tools, undefined);
  assert.equal(options.promptCache, false);
  assert.equal(options.snapshotPath, undefined);
  const events = await run(a);
  assert.equal(generate.mock.calls[1]!.this, titleCall.this);
  assert.equal(calls.at(-1)?.enableThinking, true);
  assert.equal(events.at(-1)?.type, "modelMetadataEvent");
  assert.equal(calls.at(-1)?.snapshotPath, await mlxSnapshotPath(session));
  assert.ok(calls.at(-1)?.signal);
  await run(b);
  assert.equal(calls.at(-1)?.snapshotPath, undefined);
  assert.deepEqual(loads, [
    { maxEntries: 3, ttlSeconds: 30, minCacheableTokens: 2, maxBytes: 4096 },
  ]);
  await extractingMemory.run(true, () => run(a));
  assert.equal(calls.at(-1)?.promptCache, false);
  assert.equal(calls.at(-1)?.snapshotPath, undefined);
  const cold = create({}, { model: dir }, undefined, session);
  await run(cold);
  assert.equal(calls.at(-1)?.promptCache, false);
  assert.equal(calls.at(-1)?.snapshotPath, undefined);
  const title = await generateSessionTitle(a, "wait", { timeoutMs: 30 });
  assert.equal(title, null);
  assert.equal(calls.at(-1)?.signal?.aborted, true);
  assert.equal(calls.at(-1)?.enableThinking, false);
  const early = AbortSignal.abort();
  const before = calls.length;
  await assert.rejects(
    Array.fromAsync(b.stream(input("wait"), { cancelSignal: early })),
    { name: "AbortError" },
  );
  assert.equal(calls.length, before);
  const controller = new AbortController();
  const it = a
    .stream(input("wait"), { cancelSignal: controller.signal })
    [Symbol.asyncIterator]();
  await it.next();
  const first = calls.at(-1)!.signal!;
  const pending = it.next();
  const other = b.stream(input("wait"))[Symbol.asyncIterator]();
  await other.next();
  const second = calls.at(-1)!.signal!;
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.ok(first.aborted);
  assert.equal(second.aborted, false);
  await other.return!();
  assert.ok(second.aborted);
  const closing = a.stream(input("wait"))[Symbol.asyncIterator]();
  await closing.next();
  const active = calls.at(-1)!.signal!;
  await releaseModelContext(a);
  assert.ok(active.aborted);
  assert.equal(a.hasContext, false);
  await closing.return!();
  await run(a);
  assert.equal(loads.length, 2);
  assert.equal(a.hasContext, true);

  const { closeAgentSession } =
    await import("../src/core/memory/session-close.js");
  const beforeClose = calls.length;
  const agent = {
    model: a,
    appState: new Map([["sessionId", session.sessionId]]),
    memoryManager: {
      flush: () =>
        extractingMemory.run(true, () =>
          Array.fromAsync(
            a.stream(input("wait"), { cancelSignal: closingSignal.getStore() }),
          ),
        ),
    },
  } as unknown as Agent;
  await closeAgentSession(agent, 40);
  assert.equal(calls.length, beforeClose + 1);
  assert.ok(calls.at(-1)?.signal?.aborted);
  assert.equal(calls.at(-1)?.snapshotPath, undefined);
  assert.equal(a.hasContext, false);
  // Closing an unloaded session must not start another extraction.
  await closeAgentSession(agent, 40);
  assert.equal(calls.length, beforeClose + 1);
});

test("MLX snapshots expire, remain isolated, and are removed on session deletion", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman-mlx-snapshot-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sessionsRoot = join(dir, "sessions");
  const one = (await mlxSnapshotPath({ sessionsRoot, sessionId: "one" }))!;
  const two = (await mlxSnapshotPath({ sessionsRoot, sessionId: "two" }))!;
  assert.notEqual(one, two);
  await writeFile(one, "old");
  await writeFile(two, "keep");
  await utimes(one, 1, 1);
  await pruneMlxSnapshots(sessionsRoot);
  await assert.rejects(stat(one), { code: "ENOENT" });
  await writeFile(one, "new");
  await new FlatFileStorage(sessionsRoot).deleteSession({ sessionId: "one" });
  await assert.rejects(stat(one), { code: "ENOENT" });
  assert.equal(await readFile(two, "utf8"), "keep");
  assert.ok(
    MlxProviderOptionsSchema.safeParse({
      promptCache: { persist: true, maxBytes: 0 },
    }).success,
  );
  for (const maxBytes of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(
      MlxProviderOptionsSchema.safeParse({ promptCache: { maxBytes } }).success,
      false,
    );
  }
});

test("MLX maps repeated native IDs to distinct calls and replays each result with its own ID", async (t) => {
  const { create, dir } = await setupMlx(t);
  const model = create({}, { model: dir });
  t.after(() => model.releaseContext());
  const steps = [
    ["directory_tree", "/workspace"],
    ["list_directory", "/workspace"],
    ["list_directory", "."],
  ] as const;
  const { createToolHistoryRecoveryPlugin } =
    await import("../src/core/agent/tool-history-recovery.js");
  const agent = new Agent({
    model,
    printer: false,
    plugins: [createToolHistoryRecoveryPlugin()],
    tools: ["directory_tree", "list_directory"].map((name) =>
      tool({
        name,
        description: name,
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
        },
        callback: async (input) => {
          if ((input as { path: string }).path !== ".")
            throw Error("No such path");
          return "README.md";
        },
      }),
    ),
  });
  let round = 0;
  const native = t.mock.method(
    MlexModel.prototype,
    "generate",
    async (...args: Parameters<import("mlex.js").MlexModel["generate"]>) => {
      const step = steps[round++];
      if (!step)
        args[2]!(null, {
          id: 1,
          finished: false,
          kind: "text",
          text: "Found README.md",
        });
      return {
        text: step ? "" : "Found README.md",
        finishReason: step ? "toolCalls" : "stop",
        toolCalls: step
          ? [
              {
                id: "call_0",
                name: step[0],
                argumentsJson: JSON.stringify({ path: step[1] }),
              },
            ]
          : [],
        usage: { promptTokens: 10, cachedTokens: 0, completionTokens: 2 },
      };
    },
  );
  await agent.invoke("List the files");
  assert.equal(round, 4);
  const history = native.mock.calls[3]!
    .arguments[0] as import("mlex.js").JsChatMessage[];
  const calls = history.flatMap((m) => m.toolCalls ?? []);
  const results = history.filter((m) => m.role === "tool");
  assert.equal(new Set(calls.map((c) => c.id)).size, 3);
  assert.deepEqual(
    calls.map((c) => [c.name, JSON.parse(c.argumentsJson).path]),
    steps,
  );
  for (const [index, invocation] of native.mock.calls.entries()) {
    const messages = invocation
      .arguments[0] as import("mlex.js").JsChatMessage[];
    assert.deepEqual(
      messages.filter((m) => m.role === "tool").map((m) => m.toolCallId),
      calls.slice(0, index).map((c) => c.id),
    );
  }
  assert.match(results[0]!.content, /No such path/);
  assert.match(results[1]!.content, /No such path/);
  assert.match(results[2]!.content, /README.md/);
  assert.match(JSON.stringify(agent.messages.at(-1)), /Found README.md/);
});
