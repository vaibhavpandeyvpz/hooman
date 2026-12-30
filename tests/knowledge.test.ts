import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

for (const [title, fixture] of [
  [
    "project graph migration, temporal review and budgeted Strands recall",
    "knowledge.ts",
  ],
  [
    "graph traversal, rejection and transactional correction rollback",
    "knowledge-integrity.ts",
  ],
  [
    "default SDK graph tools, extraction, web capture and opt-out",
    "knowledge-agent.mjs",
  ],
] as const)
  test(title, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "knowledge #"));
    t.after(() => rm(dir, { force: true, recursive: true }));
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url)),
        dir,
      ],
      { timeout: 120_000, env: { ...process.env, HOOMAN_HOME: dir } },
    );
  });
