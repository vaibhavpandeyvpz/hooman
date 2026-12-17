import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Registry } from "../src/core/skills/registry.js";
import { ExecProgress } from "../src/exec/progress.js";

test("installed skills are read offline, with multi-line descriptions and the actual file path", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "hooman-skills-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const registry = new Registry(cwd);
  assert.deepEqual(await registry.list(), []);
  const dir = join(cwd, "skills", "local-name");
  await mkdir(dir, { recursive: true });
  await mkdir(join(cwd, "skills", "empty"));
  const path = join(dir, "SKILL.md");
  await writeFile(
    path,
    "---\r\nname: Sample\r\ndescription: >-\r\n  Review\r\n  changes\r\n---\r\n",
  );
  assert.deepEqual(await registry.list(), [
    { name: "Sample", description: "Review changes", path },
  ]);
  await assert.rejects(registry.delete("."), /Invalid skill/);
  await assert.rejects(registry.install("--help"), /Enter a skill/);
});

test("catalog details are requested on demand and service errors differ from zero matches", async (t) => {
  const registry = new Registry(".");
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    requests.push(input);
    if (input.includes("offline")) return new Response("", { status: 503 });
    if (input.includes("empty")) return Response.json({ skills: [] });
    if (input.includes("/api/search"))
      return Response.json({
        skills: [
          {
            name: "Sample",
            skillId: "test",
            source: "owner/repo",
            installs: 5,
          },
        ],
      });
    return new Response(
      '<meta name="description" content="Inspect &amp; compare">',
    );
  });
  const result = await registry.search("sample");
  assert.equal(requests.length, 1);
  assert.equal(result[0]!.slug, "owner/repo@test");
  assert.equal(await registry.describe(result[0]!), "Inspect & compare");
  assert.equal(requests[1], "https://skills.sh/owner/repo/test");
  assert.deepEqual(await registry.search("empty"), []);
  await assert.rejects(registry.search("offline"), /Could not search/);
});

test("exec reports concurrent calls, stays quiet during prompts and releases timers", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const lines: string[] = [];
  const progress = new ExecProgress({
    isTTY: true,
    write: (text) => lines.push(text),
  });
  progress.start("1", "shell");
  progress.start("2", "lookup");
  t.mock.timers.tick(5000);
  assert.match(lines[0]!, /shell 5s · lookup 5s/);
  await progress.prompt(async () => {
    progress.finish("2", true);
    t.mock.timers.tick(10000);
    assert.equal(lines.length, 1);
  });
  assert.match(lines[1]!, /lookup · Done · 5.0s/);
  progress.finish("1", false);
  assert.match(lines[2]!, /shell · Failed · 15.0s/);
  progress.start("3", "cancelled");
  progress.stop();
  const pipe = new ExecProgress({
    isTTY: false,
    write: (text) => lines.push(text),
  });
  pipe.start("4", "shell");
  t.mock.timers.tick(60000);
  pipe.finish("4", true);
  assert.equal(lines.length, 3);
});
