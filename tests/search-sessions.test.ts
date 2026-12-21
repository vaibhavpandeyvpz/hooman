import {
  initPrompt,
  skillCommandPrompt,
} from "../src/core/prompts/commands.js";
import { voicePrompt } from "../src/core/voice/prompt.js";
import { Vision } from "../src/core/vision/index.js";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Message, TextBlock } from "@strands-agents/sdk";
import { searchSessions } from "../src/core/sessions/search-sessions.js";
import { createSessionSearchTool } from "../src/core/tools/search-sessions.js";

function message(role: "user" | "assistant", text: string) {
  return new Message({ role, content: [new TextBlock(text)] }).toJSON();
}

test("searches saved titles and paired messages without reading the active session into results", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "hooman-history-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const root = join(tmp, "sessions");
  async function save(
    id: string,
    title: string,
    messages: unknown[],
    userId = "owner",
    mtime = 1,
    base = root,
  ) {
    const dir = join(base, id);
    await mkdir(dir, { recursive: true });
    const path = join(dir, "snapshot_latest.json");
    await writeFile(
      path,
      JSON.stringify({
        data: { state: { userId, "hooman.title": title }, messages },
      }),
    );
    await utimes(path, mtime, mtime);
    return path;
  }

  const phrase = "Worker[3]";
  const original = await save("older", "Retry investigation", [
    message("user", "Why did the retry fail?"),
    {
      role: "user",
      content: [
        { toolResult: { content: [{ text: "private-tool-payload" }] } },
      ],
    },
    message("assistant", `${"x".repeat(500)} ${phrase} had a stale token.`),
    null,
    message("assistant", "The test now passes."),
    message("user", `Can we monitor ${phrase}?`),
    message("assistant", "Yes, add a metric."),
  ]);
  await save("newer", `Fix ${phrase}`, [], "owner", 2);
  await save("current", phrase, [message("user", phrase)]);
  await save("other-user", phrase, [message("user", phrase)], "other");
  await save("unknown-owner", phrase, [], "");
  const outside = await save(
    "other-project",
    phrase,
    [],
    "owner",
    1,
    join(tmp, "outside"),
  );
  await symlink(
    join(tmp, "outside", "other-project"),
    join(root, "linked-dir"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await mkdir(join(root, "linked-file"));
  const linkedSnapshot = join(root, "linked-file", "snapshot_latest.json");
  try {
    await symlink(outside, linkedSnapshot, "file");
  } catch (error) {
    if (
      process.platform !== "win32" ||
      (error as NodeJS.ErrnoException).code !== "EPERM"
    )
      throw error;
    // Windows without Developer Mode allows junctions but not file symlinks.
    // Exercise the same lstat rejection of a linked snapshot path.
    t.diagnostic(
      "Using a junction at the snapshot path because Windows denied file symlink creation.",
    );
    await symlink(
      join(tmp, "outside", "other-project"),
      linkedSnapshot,
      "junction",
    );
  }
  await mkdir(join(root, "corrupt"));
  await writeFile(join(root, "corrupt", "snapshot_latest.json"), "{");

  const options = {
    root,
    query: phrase.toLowerCase(),
    sessionId: "current",
    userId: "owner",
    scope: "all" as const,
    limit: 5,
  };
  const result = await searchSessions(options);
  assert.equal(result.totalMatches, 2);
  assert.deepEqual(
    result.matches.map((entry) => entry.sessionId),
    ["newer", "older"],
  );
  assert.equal(result.matches[0]?.titleMatch, `Fix ${phrase}`);
  const matched = result.matches[1];
  assert.equal(matched?.snapshotPath, original);
  assert.deepEqual(
    matched?.turns.map(({ prompt, response }) => [
      prompt?.messageIndex,
      prompt?.matched,
      response?.messageIndex,
      response?.matched,
    ]),
    [
      [5, true, 6, false],
      [0, false, 2, true],
    ],
  );
  assert.ok(
    matched?.turns[1]?.response?.excerpt.includes(
      `${phrase} had a stale token`,
    ),
  );
  assert.ok((matched?.turns[1]?.response?.excerpt.length ?? Infinity) <= 202);
  assert.deepEqual(
    (await searchSessions({ ...options, scope: "messages" })).matches.map(
      (entry) => entry.sessionId,
    ),
    ["older"],
  );
  assert.equal(
    (await searchSessions({ ...options, scope: "title" })).matches.length,
    1,
  );
  assert.equal(
    (await searchSessions({ ...options, limit: 1 })).matches.length,
    1,
  );
  assert.equal(
    (await searchSessions({ ...options, query: "private-tool-payload" }))
      .totalMatches,
    0,
  );
  assert.equal(
    (await searchSessions({ ...options, query: "Worker3" })).totalMatches,
    0,
  );
  await assert.rejects(
    searchSessions({ ...options, signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
});

test("the SDK tool fails closed without invocation context", async () => {
  const tool = createSessionSearchTool("unused", () => {
    throw new Error("unexpected scope lookup");
  });
  const result = await tool.invoke({
    query: "history",
    scope: "all",
    limit: 5,
  });
  assert.equal(result.totalMatches, 0);
  assert.ok("unavailable" in result);
  await assert.rejects(tool.invoke({ query: "  ", scope: "all", limit: 5 }));
});

test("search and fallback titles use the visible prompt without generated instructions", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "hooman-visible-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "saved");
  await mkdir(directory);
  const voice = voicePrompt(
    { text: "Read this", at: Date.now() },
    undefined,
    new Vision(),
    true,
    false,
    true,
  );
  const messages = [
    message("user", initPrompt("Focus on testing")),
    message("user", skillCommandPrompt("review", "Changes")),
    message("user", voice.text),
  ];
  await writeFile(
    join(directory, "snapshot_latest.json"),
    JSON.stringify({ data: { state: { userId: "owner" }, messages } }),
  );
  const search = (query: string) =>
    searchSessions({
      root,
      query,
      sessionId: "current",
      userId: "owner",
      scope: "all",
      limit: 5,
    });
  for (const term of [
    "skill_name",
    "spoken progress",
    "no current screenshot",
    "explore the current project",
  ])
    assert.equal((await search(term)).totalMatches, 0);
  const [hit] = (await search("changes")).matches;
  assert.equal(hit?.title, "/init Focus on testing");
  assert.equal(hit?.turns[0]?.prompt?.excerpt, "/review Changes");
  assert.equal(hit?.turns[0]?.prompt?.messageIndex, 1);
  assert.equal(
    (await search("Read this")).matches[0]?.turns[0]?.prompt?.excerpt,
    "Read this",
  );
});
