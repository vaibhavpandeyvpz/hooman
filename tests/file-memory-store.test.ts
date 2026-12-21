import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { FileMemoryStore } from "../src/core/memory/file-store.js";

async function fixture(t: TestContext, contents: string[]) {
  const baseDir = await mkdtemp(join(tmpdir(), "hooman-memory-"));
  t.after(() => rm(baseDir, { recursive: true, force: true }));
  const rows = contents.map((content, index) => {
    const date = new Date(Date.UTC(2020 + index, 0, 1)).toISOString();
    return JSON.stringify({
      storeName: "test",
      content,
      createdAt: date,
      updatedAt: date,
    });
  });
  await writeFile(join(baseDir, "default.jsonl"), rows.join("\n"));
  const store = new FileMemoryStore({ baseDir, name: "test" });
  return async (query: string) =>
    (await store.search(query)).map((entry) => entry.content);
}

test("freshness cannot create a match or pad results with unrelated entries", async (t) => {
  const search = await fixture(t, ["release notes", "calendar"]);
  assert.deepEqual(await search("bicycle"), []);
  assert.deepEqual(await search("release"), ["release notes"]);
});

test("Unicode queries match their own entries, including canonically equivalent text", async (t) => {
  const search = await fixture(t, ["東京", "京都", "café"]);
  assert.deepEqual(await search("東京"), ["東京"]);
  assert.deepEqual(await search("大阪"), []);
  assert.deepEqual(await search("CAFE\u0301"), ["café"]);
});

test("only blank queries list recent entries", async (t) => {
  const search = await fixture(t, ["older", "newer"]);
  for (const query of ["", " \t"])
    assert.deepEqual(await search(query), ["newer", "older"]);
  for (const query of ["!!!", "🦊"]) assert.deepEqual(await search(query), []);
});

test("lexical strength ranks first, then freshness breaks ties", async (t) => {
  const search = await fixture(t, [
    "release notes A",
    "release notes B",
    "release",
  ]);
  assert.deepEqual(await search("release notes"), [
    "release notes B",
    "release notes A",
    "release",
  ]);
});
