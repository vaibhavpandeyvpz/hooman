import { System } from "../src/core/prompts/system.js";
import { SessionConfig } from "../src/core/session-config.js";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readdir,
  rm,
  writeFile,
  readFile,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import type { Agent } from "@strands-agents/sdk";
import type { Llama, LlamaChat, ChatHistoryItem } from "node-llama-cpp";
import { ContextPool } from "../src/core/models/llama-cpp/context-pool.js";
import { KvCache } from "../src/core/models/llama-cpp/kv-cache.js";
import { closeAgentSession } from "../src/core/memory/session-close.js";
import { closingSignal } from "../src/core/memory/runtime.js";
import { create } from "../src/core/models/llama-cpp/index.js";
import { FlatFileStorage } from "../src/core/sessions/flat-file-storage.js";

test("VRAM pressure frees idle contexts in LRU order and leaves in-use contexts alone", async () => {
  const pool = new ContextPool();
  const released: string[] = [];
  let free = 0;
  const owner = (name: string) => ({
    async releaseContext() {
      released.push(name);
      free += 100;
    },
  });
  const a = owner("a"),
    b = owner("b"),
    c = owner("c");
  pool.park(a);
  pool.park(b);
  pool.park(c);
  pool.park(a);
  pool.remove(c);
  const llama = {
    gpu: "cuda",
    vramPaddingSize: 0,
    async getVramState() {
      return { free, total: 1000 };
    },
  } as unknown as Llama;
  await pool.allocate(llama, async () => released.push("allocated"));
  assert.deepEqual(released, ["b", "allocated"]);
  await pool.allocate(llama, async () => {});
  assert.equal(released.length, 2);
  free = 0;
  await pool.allocate(llama, async () => {});
  assert.deepEqual(released, ["b", "allocated", "a"]);
});

test("an idle timeout is cancelled on reuse and a failed allocation unlocks the pool", async () => {
  const pool = new ContextPool(10);
  let freed = 0;
  const owner = {
    async releaseContext() {
      freed++;
    },
  };
  pool.park(owner);
  pool.remove(owner);
  await wait(25);
  assert.equal(freed, 0);
  pool.park(owner);
  await wait(25);
  assert.equal(freed, 1);
  const llama = {} as Llama;
  await assert.rejects(
    pool.allocate(llama, async () => {
      throw new Error("no memory");
    }),
  );
  assert.equal(await pool.allocate(llama, async () => 42), 42);
});

test("session close cancels slow extraction, releases native state and skips cold sessions", async (t) => {
  const model = create({}, { model: "never-loaded.gguf" });
  let signal: AbortSignal | undefined;
  const agent = {
    model,
    appState: new Map(),
    memoryManager: {
      flush() {
        signal = closingSignal.getStore();
        return new Promise(() => {});
      },
    },
  } as unknown as Agent;
  const release = t.mock.method(model, "releaseContext", async () => {});
  await closeAgentSession(agent, 20);
  assert.equal(signal, undefined);
  t.mock.getter(model, "hasContext", () => true);
  await closeAgentSession(agent, 20);
  assert.equal((signal as AbortSignal | undefined)?.aborted, true);
  assert.equal(release.mock.callCount(), 2);
});

const system: ChatHistoryItem[] = [{ type: "system", text: "Instructions" }];
const history: ChatHistoryItem[] = [
  ...system,
  { type: "user", text: "private" },
  { type: "model", response: ["OK"] },
];
async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "hooman-kv-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessionsRoot = join(root, "sessions"),
    path = join(root, "model.gguf"),
    dir = join(root, "llama-kv");
  await writeFile(path, "gguf");
  const cache = (sessionId: string, effort?: string) =>
    new KvCache({ sessionId, sessionsRoot }, path, effort);
  const events: string[] = [];
  const chat = () => {
    const sequence = {
      nextTokenIndex: 0,
      needsCheckpoints: true,
      async clearHistory() {
        this.nextTokenIndex = 0;
      },
      async saveStateToFile(file: string) {
        events.push("save");
        await writeFile(file, String(this.nextTokenIndex));
        return { fileSize: 4 };
      },
      async loadStateFromFile(file: string) {
        this.nextTokenIndex = Number(await readFile(file, "utf8"));
        events.push("load " + this.nextTokenIndex);
      },
      async takeCheckpoint() {
        events.push("checkpoint");
      },
    };
    return {
      model: {
        llama: { gpu: "cuda", llamaCppRelease: { release: "test" } },
        gpuLayers: 25,
      },
      sequence,
      context: { contextSize: 4096 },
      chatWrapper: { wrapperName: "test" },
      async loadChatAndCompleteUserMessage(items: ChatHistoryItem[]) {
        sequence.nextTokenIndex = items.length * 1024;
        events.push("prefill " + items.length);
      },
    } as unknown as LlamaChat;
  };
  return { cache, chat, dir, events, path, sessionsRoot };
}

test("concurrent sessions share system prefill, while conversation snapshots are private and deleted with their session", async (t) => {
  const { cache, chat, events, sessionsRoot, dir } = await setup(t);
  const a = cache("A"),
    first = chat();
  await Promise.all([
    a.preload(first, system, undefined),
    cache("B").preload(chat(), system, undefined),
  ]);
  assert.equal(events.filter((e) => e === "prefill 1").length, 1);
  assert.equal(events.filter((e) => e === "load 1024").length, 1);
  await a.preload(first, history, undefined);
  events.length = 0;
  await cache("A").preload(chat(), history, undefined);
  assert.deepEqual(events, ["load 3072", "checkpoint"]);
  events.length = 0;
  await cache("B").preload(chat(), history, undefined);
  assert.deepEqual(events, [
    "load 1024",
    "checkpoint",
    "prefill 3",
    "checkpoint",
    "save",
  ]);
  await new FlatFileStorage(sessionsRoot).deleteSession({ sessionId: "A" });
  assert.equal((await readdir(dir)).length, 2);
  events.length = 0;
  await cache("A").preload(chat(), history, undefined);
  assert.equal(events[0], "load 1024");
});

test("mismatched prompts, tools, model files and corrupt or expired states are never passed to the native loader", async (t) => {
  const { cache, chat, events, dir, path } = await setup(t);
  await cache("A").preload(chat(), system, undefined);
  const file = join(dir, (await readdir(dir))[0]!);
  await writeFile(file, "damaged");
  await cache("B").preload(chat(), system, undefined);
  await utimes(file, new Date(0), new Date(0));
  await cache("C").preload(chat(), system, undefined);
  await cache("D").preload(
    chat(),
    [{ type: "system", text: "Other" }],
    undefined,
  );
  await cache("E").preload(chat(), system, { foo: { description: "foo" } });
  await cache("F", "high").preload(chat(), system, undefined);
  await writeFile(path, "changed model");
  await cache("G").preload(chat(), system, undefined);
  assert.equal(events.filter((e) => e.startsWith("load")).length, 0);
});

test("a changed transcript or a smaller context cannot restore incompatible KV state", async (t) => {
  const { cache, chat, events } = await setup(t);
  await cache("A").preload(chat(), history, undefined);
  events.length = 0;
  const smaller = chat();
  Object.assign(smaller.context, { contextSize: 2048 });
  await cache("A").preload(smaller, history, undefined);
  assert.deepEqual(events, ["prefill 3", "checkpoint"]);
  events.length = 0;
  await cache("A").preload(
    chat(),
    [
      ...system,
      { type: "user", text: "changed" },
      { type: "model", response: ["OK"] },
    ],
    undefined,
  );
  assert.deepEqual(events, ["prefill 3", "checkpoint", "save"]);
});

test("a failed native restore clears the sequence and evaluates the prompt normally", async (t) => {
  const { cache, chat, events } = await setup(t);
  await cache("A").preload(chat(), system, undefined);
  const target = chat();
  const clear = t.mock.method(target.sequence, "clearHistory");
  t.mock.method(target.sequence, "loadStateFromFile", async () => {
    throw new Error("incompatible");
  });
  events.length = 0;
  await cache("B").preload(target, system, undefined);
  assert.equal(clear.mock.callCount(), 2);
  assert.deepEqual(events, ["prefill 1", "checkpoint", "save"]);
});

test("llama.cpp keeps a stable prefix across start times and preserves the clock for the user turn", async (t) => {
  const { path } = await setup(t);
  const configPath = path + ".json";
  await writeFile(
    configPath,
    JSON.stringify({
      name: "Hooman",
      providers: [{ name: "Local", provider: "llama-cpp", options: {} }],
      llms: [{ name: "Model", provider: "Local", options: { model: path } }],
    }),
  );
  const config = new SessionConfig(configPath);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const first = new System(path + ".md", config);
  await first.reload();
  t.mock.timers.tick(120000);
  const second = new System(path + ".md", config);
  await second.reload();
  assert.ok(first.turnTimestamp);
  assert.notEqual(first.turnTimestamp, second.turnTimestamp);
  assert.ok(!first.content.includes(first.turnTimestamp));
  assert.equal(first.content, second.content);
});
