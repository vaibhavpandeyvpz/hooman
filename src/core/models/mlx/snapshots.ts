import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ModelSession } from "../index.js";

const budget = 2 * 1024 ** 3;
const maxAge = 24 * 60 * 60_000;
const directory = (root: string) => resolve(root, "..", "mlx-kv");
const filename = (id: string) =>
  createHash("sha256").update(id).digest("hex") + ".mlexkv";

// mlex validates the checkpoint and exact token prefix before restoring.
// Keep one file per session. Never follow a symlink to a different directory.
export async function mlxSnapshotPath(session: ModelSession) {
  const dir = directory(session.sessionsRoot);
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await lstat(dir)).isDirectory()) return;
    if (process.platform !== "win32") await chmod(dir, 0o700);
    const path = join(dir, filename(session.sessionId));
    const info = await lstat(path).catch(() => undefined);
    if (info && !info.isFile()) return;
    if (info && Date.now() - info.mtimeMs > maxAge)
      await rm(path, { force: true });
    return path;
  } catch {
    // Disk caching is optional, including in read-only projects.
    return;
  }
}

export async function deleteMlxSnapshot(root: string, id: string) {
  const dir = directory(root);
  if (!(await lstat(dir).catch(() => undefined))?.isDirectory()) return;
  await rm(join(dir, filename(id)), { force: true }).catch(() => {});
}

export async function pruneMlxSnapshots(root: string) {
  const dir = directory(root);
  if (!(await lstat(dir).catch(() => undefined))?.isDirectory()) return;
  const files = [];
  for (const name of await readdir(dir).catch(() => [])) {
    if (!/^[a-f0-9]{64}\.mlexkv$/.test(name)) continue;
    const path = join(dir, name);
    const info = await lstat(path).catch(() => undefined);
    if (info?.isFile())
      files.push({ path, size: info.size, time: info.mtimeMs });
  }
  let retained = 0;
  for (const file of files.sort((a, b) => b.time - a.time)) {
    if (Date.now() - file.time > maxAge || retained + file.size > budget) {
      await rm(file.path, { force: true }).catch(() => {});
    } else {
      retained += file.size;
    }
  }
}
