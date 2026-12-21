import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("encrypted Prisma records survive reopening and reject substitution", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hooman passwords #"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // libSQL can retain Windows file handles until process exit.
  execFileSync(process.execPath, [
    "--import",
    "tsx",
    fileURLToPath(new URL("./fixtures/passwords.ts", import.meta.url)),
    dir,
  ]);
});
