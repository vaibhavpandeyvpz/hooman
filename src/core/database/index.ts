import { execFile } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { lock } from "proper-lockfile";
import { PrismaClient } from "../../generated/prisma/client.js";
import { basePath } from "../utils/paths.js";

export type { PrismaClient };

const prismaDir = join(import.meta.dirname, "prisma");

async function migrate(db: PrismaClient, path: string) {
  const entries = await readdir(join(prismaDir, "migrations"), {
    withFileTypes: true,
  });
  const bundled = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  if (!bundled.length) throw new Error("Missing bundled database migrations.");

  // Avoid starting the Prisma CLI when every bundled migration has succeeded.
  const history = await db.$queryRaw<
    unknown[]
  >`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'`;
  if (history.length) {
    const rows = await db.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const applied = new Set(rows.map((row) => row.migration_name));
    if (bundled.every((name) => applied.has(name))) return;
  }

  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  await promisify(execFile)(
    process.execPath,
    [cli, "migrate", "deploy", "--config", "prisma.config.mjs"],
    {
      cwd: prismaDir,
      env: {
        ...process.env,
        HOOMAN_DATABASE_URL: "file:" + path,
        CHECKPOINT_DISABLE: "1",
      },
      windowsHide: true,
    },
  );
}

/** Open the shared local database. The caller owns the client and must disconnect it. */
export async function openDatabase(directory = basePath()) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = resolve(directory, "hooman.db");
  const adapter = new PrismaLibSql({
    url:
      "file:" + encodeURI(path).replaceAll("#", "%23").replaceAll("?", "%3F"),
  });
  const db = new PrismaClient({ adapter });
  try {
    const release = await lock(path, {
      realpath: false,
      retries: { retries: 12, minTimeout: 50, maxTimeout: 500 },
    });
    try {
      await migrate(db, path);
    } finally {
      await release();
    }
    return db;
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
}
