import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { resolveModelDir } from "../src/core/models/mlx/resolve-model.js";
import { downloadFileWithProgress } from "../src/core/utils/hub-download.js";

const repo = "test/model";
const revision = "a".repeat(40);

// Use the actual Hub cache writer, replacing only the HTTP responses.
async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "hooman-hub-"));
  const old = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(async () => {
    if (old === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = old;
    await rm(home, { recursive: true, force: true });
  });
  const stats = { blobs: 0, fail: false, pause: false };
  const resume = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL, init?: RequestInit) => {
      const path = new URL(input).pathname;
      if (path.includes("/revision/")) return Response.json({ sha: revision });
      if (path.includes("/tree/")) {
        return Response.json(
          ["config.json", "model.safetensors"].map((path) => ({
            path,
            type: "file",
          })),
        );
      }
      if (path.includes("/paths-info/")) {
        const [file] = JSON.parse(String(init?.body)).paths;
        const oid = (file === "config.json" ? "b" : "c").repeat(40);
        return Response.json([{ path: file, type: "file", oid, size: 4 }]);
      }
      assert.ok(path.includes("/resolve/"));
      if (new Headers(init?.headers).has("range")) {
        return new Response("d", {
          status: 206,
          headers: { "content-range": "bytes 0-0/4", etag: "test" },
        });
      }
      stats.blobs++;
      started.resolve();
      if (stats.pause) await resume.promise;
      if (stats.fail) throw Error("transfer interrupted");
      return new Response("data", { headers: { "content-length": "4" } });
    },
  );
  const download = (
    signal?: AbortSignal,
    ref = revision,
    filePath = "model.safetensors",
  ) =>
    downloadFileWithProgress({
      repo,
      model: repo,
      filePath,
      revision: ref,
      cacheDir: join(home, "cache", "huggingface"),
      credentials: {},
      signal,
    });
  return { download, stats, started: started.promise, resume: resume.resolve };
}

test("concurrent MLX sessions can retry an interrupted snapshot without duplicate transfers", async (t) => {
  const { stats } = await fixture(t);
  const resolveBoth = () =>
    Promise.allSettled([resolveModelDir(repo), resolveModelDir("hf:" + repo)]);
  stats.fail = true;
  const failed = await resolveBoth();
  assert.ok(
    failed.every(
      (r) =>
        r.status === "rejected" &&
        /transfer interrupted/.test(String(r.reason)),
    ),
  );
  stats.fail = false;
  const results = await resolveBoth();
  const dirs = results.map((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  });
  assert.equal(dirs[0], dirs[1]);
  assert.equal(
    await readFile(join(dirs[0]!, "model.safetensors"), "utf8"),
    "data",
  );
  assert.equal(stats.blobs, 4);
});

test("different snapshot paths sharing a blob have only one writer", async (t) => {
  const { download, stats } = await fixture(t);
  const results = await Promise.allSettled([
    download(),
    download(undefined, "d".repeat(40), "copy.safetensors"),
  ]);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    assert.equal(await readFile(result.value, "utf8"), "data");
  }
  assert.equal(stats.blobs, 1);
});

test("aborting a waiter leaves the active transfer and cache intact", async (t) => {
  const { download, stats, started, resume } = await fixture(t);
  stats.pause = true;
  const first = download();
  await started;
  const cancel = new AbortController();
  const waiting = download(cancel.signal);
  await delay(10);
  cancel.abort();
  try {
    await assert.rejects(waiting, { name: "AbortError" });
  } finally {
    resume();
  }
  assert.equal(await first, await download());
  assert.equal(stats.blobs, 1);
});
