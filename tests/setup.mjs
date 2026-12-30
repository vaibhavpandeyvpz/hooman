import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let home;

export async function globalSetup() {
  home = await mkdtemp(join(tmpdir(), "hooman-tests-"));
  process.env.HOOMAN_HOME = home;
}

export async function globalTeardown() {
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
