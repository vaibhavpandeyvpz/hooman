import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  utimes,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import type {
  ChatHistoryItem,
  ChatModelFunctions,
  LlamaChat,
  LlamaModel,
} from "node-llama-cpp";
import type { ModelSession } from "../index.js";

const budget = 2 * 1024 ** 3;
const maxAge = 24 * 60 * 60_000;
const minTokens = 512;
const active = new Map<string, Promise<void>>();
const identities = new WeakMap<LlamaModel, Promise<string>>();
const pattern =
  /^(system|[a-f0-9]{32})\.(\d+)\.(\d+)\.([a-f0-9]{32})\.([a-f0-9]{64})\.kv$/;
const key = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
const directory = (root: string) => resolve(root, "..", "llama-kv");

async function digest(path: string, descriptor: string) {
  const hash = createHash("sha256").update(descriptor);
  for await (const chunk of createReadStream(path, {
    highWaterMark: 1024 * 1024,
  }))
    hash.update(chunk);
  return hash.digest("hex");
}

// Native state is model-specific. Include every GGUF shard and the native
// release. Cache the identity on the loaded weights, never on a mutable path.
async function modelIdentity(model: LlamaModel, path: string) {
  const parts = Number(/-\d{5}-of-(\d{5})\.gguf$/i.exec(path)?.[1] ?? 1);
  const files = [];
  for (let i = 1; i <= parts; i++) {
    const file = resolve(
      path.replace(
        /-\d{5}(-of-\d{5}\.gguf)$/i,
        "-" + String(i).padStart(5, "0") + "$1",
      ),
    );
    const f = await stat(file, { bigint: true });
    files.push([file, f.dev, f.ino, f.size, f.ctimeNs, f.mtimeNs].map(String));
  }
  return key([
    1,
    files,
    await (await import("node-llama-cpp")).getModuleVersion(),
    model.llama.llamaCppRelease,
    model.llama.buildType,
    process.platform,
    process.arch,
    model.llama.gpu,
    model.gpuLayers,
    model.architecture,
  ]);
}

async function entries(dir: string) {
  const files = [];
  for (const name of await readdir(dir)) {
    if (/^[a-f0-9-]{36}\.tmp$/.test(name)) {
      const tmp = join(dir, name);
      const info = await lstat(tmp).catch(() => undefined);
      if (info?.isFile() && Date.now() - info.mtimeMs > maxAge)
        await rm(tmp, { force: true }).catch(() => {});
      continue;
    }
    const match = pattern.exec(name);
    if (!match) continue;
    const path = join(dir, name);
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isFile()) continue;
    files.push({
      path,
      owner: match[1]!,
      length: Number(match[2]),
      tokens: Number(match[3]),
      fingerprint: match[4]!,
      descriptor: match.slice(1, 5).join("."),
      checksum: match[5]!,
      time: info.mtimeMs,
      size: info.size,
    });
  }
  return files.sort((a, b) => b.time - a.time);
}

export async function deleteSessionKv(root: string, id: string) {
  const owner = key(id);
  for (const file of await entries(directory(root)).catch(() => [])) {
    if (file.owner === owner)
      await rm(file.path, { force: true }).catch(() => {});
  }
}

async function prune(dir: string) {
  let bytes = 0;
  const seen = new Set<string>();
  for (const file of await entries(dir)) {
    const id = file.owner === "system" ? file.fingerprint : file.owner;
    if (
      seen.has(id) ||
      Date.now() - file.time > maxAge ||
      bytes + file.size > budget
    ) {
      await rm(file.path, { force: true }).catch(() => {});
    } else {
      seen.add(id);
      bytes += file.size;
    }
  }
}

/** Disk snapshots end before the pending user message. This is a stable
 * checkpoint even on hybrid models that cannot rewind an arbitrary token. */
export class KvCache {
  private cold = true;
  private savedTokens = 0;

  constructor(
    private readonly session: ModelSession,
    private readonly path: string,
    private readonly effort?: string,
  ) {}

  async preload(
    chat: LlamaChat,
    history: ChatHistoryItem[],
    functions: ChatModelFunctions | undefined,
    signal?: AbortSignal,
  ) {
    const { sequence, context, model } = chat;
    const dir = directory(this.session.sessionsRoot);
    const owner = key(this.session.sessionId);
    let identity = identities.get(model);
    if (!identity) {
      identity = modelIdentity(model, this.path);
      identities.set(model, identity);
    }
    const runtime = key([
      await identity,
      context.flashAttention,
      context.kvCacheKeyType,
      context.kvCacheValueType,
      this.effort,
      chat.chatWrapper.wrapperName,
      functions,
    ]);
    const fingerprint = (length: number) =>
      key([runtime, history.slice(0, length)]);
    const systemOnly = history.length === 1 && history[0]?.type === "system";
    const sharedKey = join(dir, fingerprint(1));
    if (this.cold && active.has(sharedKey))
      await active.get(sharedKey)?.catch(() => {});
    signal?.throwIfAborted();
    const work = (async () => {
      if (this.cold) {
        this.cold = false;
        const files = await entries(dir).catch(() => []);
        const candidates = files
          .filter(
            (f) =>
              f.tokens < context.contextSize &&
              f.length <= history.length &&
              f.time > Date.now() - maxAge &&
              (f.owner === owner ||
                (f.owner === "system" &&
                  f.length === 1 &&
                  history[0]?.type === "system")) &&
              f.fingerprint === fingerprint(f.length),
          )
          .sort((a, b) => b.length - a.length);
        for (const file of candidates) {
          try {
            if (
              file.size > budget ||
              (await digest(file.path, file.descriptor)) !== file.checksum
            )
              continue;
            signal?.throwIfAborted();
            await sequence.clearHistory();
            await sequence.loadStateFromFile(file.path, { acceptRisk: true });
            if (sequence.nextTokenIndex !== file.tokens) {
              await sequence.clearHistory();
              continue;
            }
            await utimes(file.path, new Date(), new Date()).catch(() => {});
            this.savedTokens = file.tokens;
            if (sequence.needsCheckpoints) await sequence.takeCheckpoint();
            if (file.length === history.length) return;
            break;
          } catch {
            signal?.throwIfAborted();
            await sequence.clearHistory();
          }
        }
      }
      signal?.throwIfAborted();
      // The wrapper reconciles tokens as it extends a shorter prefix.
      await chat.loadChatAndCompleteUserMessage(history, {
        functions,
        maxTokens: 0,
        signal,
      });
      if (sequence.needsCheckpoints) await sequence.takeCheckpoint();
      const tokens = sequence.nextTokenIndex;
      if (
        tokens < this.savedTokens + minTokens ||
        tokens >= context.contextSize ||
        signal?.aborted
      )
        return;
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const disk = await statfs(dir);
      if (disk.bavail * disk.bsize < budget) return;
      const tmp = join(dir, randomUUID() + ".tmp");
      try {
        const { fileSize } = await sequence.saveStateToFile(tmp);
        if (fileSize > budget || signal?.aborted) return;
        await chmod(tmp, 0o600);
        const descriptor = [
          systemOnly ? "system" : owner,
          history.length,
          tokens,
          fingerprint(history.length),
        ].join(".");
        const name = descriptor + "." + (await digest(tmp, descriptor)) + ".kv";
        signal?.throwIfAborted();
        const target = join(dir, name);
        await rename(tmp, target);
        if (signal?.aborted) {
          await rm(target, { force: true });
          return;
        }
        this.savedTokens = tokens;
        await prune(dir);
      } finally {
        await rm(tmp, { force: true }).catch(() => {});
      }
    })();
    if (systemOnly) active.set(sharedKey, work);
    try {
      await work;
    } finally {
      if (active.get(sharedKey) === work) active.delete(sharedKey);
    }
  }
}
