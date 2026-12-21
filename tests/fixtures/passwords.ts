import { mock } from "node:test";
import { CredentialStore } from "credicrypt";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { openDatabase } from "../../src/core/database/index.js";
import { PasswordService } from "../../src/core/passwords/index.js";
import { PrismaPasswordBackend } from "../../src/core/passwords/backends/index.js";
import { createCredentialSearchTool } from "../../src/core/tools/credentials/index.js";

const dir = process.argv[2]!;
process.env.HOOMAN_HOME = dir;
let saved: string | undefined;
let writes = 0;
let reads = 0;
mock.method(CredentialStore.prototype, "get", async () => {
  reads++;
  return saved ?? null;
});
mock.method(
  CredentialStore.prototype,
  "set",
  async (service: string, name: string, value: string) => {
    assert.deepEqual([service, name], ["crypt", "encryption_key"]);
    writes++;
    saved = value;
  },
);
const db = await PrismaPasswordBackend.open(dir);
const service = await PasswordService.open(db);
const value = "  test-password 🔒  ";
try {
  await db.create("Preexisting", {
    ciphertext: Buffer.alloc(28),
    app: "Notes",
    username: "private-user",
  });
  assert.deepEqual(await service.list(), ["Preexisting"]);
  assert.deepEqual(await service.listMetadata(), [
    { name: "Preexisting", username: "private-user", app: "Notes" },
  ]);
  assert.equal(reads, 0);
  assert.deepEqual(await service.search("notes"), ["Preexisting"]);
  assert.equal(await service.get("Preexisting", "app"), "Notes");
  const search = createCredentialSearchTool();
  for (const query of ["  exist ", "NOTES", "private"]) {
    assert.deepEqual(await search.invoke({ query, source_type: "password" }), {
      matches: [{ source_type: "password", source: "Preexisting" }],
      totalMatches: 1,
    });
  }
  assert.equal(reads, 0);
  await assert.rejects(service.get("Preexisting"), /Missing/);
  await assert.rejects(service.create("New", value), /Missing/);
  assert.equal(writes, 0);
  await service.delete("Preexisting");
  await service.create("Work", value, {
    username: "alice@example.test",
    app: "Calendar",
  });
  assert.equal(Buffer.from(saved!, "base64").length, 32);
  assert.equal(await service.get("Work", "username"), "alice@example.test");
  assert.equal(await service.get("Work", "app"), "Calendar");
  assert.deepEqual(await service.search("ALICE"), ["Work"]);
  assert.deepEqual(await service.search("calEN"), ["Work"]);
  assert.deepEqual(await service.search(value), []);
  await assert.rejects(service.create("Work", "replacement"), /already exists/);
  await assert.rejects(service.create("empty", ""), /nonempty/);
  await assert.rejects(service.update("missing", value), /not found/);
  const first = await db.get("Work");
  assert.ok(first);
  assert.ok(!Buffer.from(first.ciphertext).includes(value));
  await service.update("Work", value);
  assert.notDeepEqual(await db.get("Work"), first);
  await db.create("Other", { ciphertext: first.ciphertext });
  await assert.rejects(service.get("Other", "username"), /no username/);
  assert.equal(first.username, "alice@example.test");
  assert.equal(first.app, "Calendar");
  await assert.rejects(service.get("Other"), /authenticate/);
  assert.deepEqual(await service.list(), ["Other", "Work"]);
  assert.deepEqual(await service.search("oR"), ["Work"]);
} finally {
  await service.close();
}
const bytes = await readFile(join(dir, "hooman.db"));
assert.ok(!bytes.includes(value));
assert.ok(bytes.includes("alice@example.test"));
assert.ok(bytes.includes("Calendar"));
assert.ok(!bytes.includes(saved!));
const open = async () =>
  PasswordService.open(await PrismaPasswordBackend.open(dir));
const reopened = await open();
try {
  assert.equal(await reopened.get("Work"), value);
  assert.equal(await reopened.get("Work", "app"), "Calendar");
  await reopened.update("Work", undefined, { username: "bob", app: null });
  assert.equal(await reopened.get("Work"), value);
  await assert.rejects(reopened.get("Work", "app"), /no app/);
  await reopened.update("Work", "new");
  assert.equal(await reopened.get("Work", "username"), "bob");
  assert.equal(await reopened.get("Work"), "new");
  await reopened.delete("Work");
  await assert.rejects(reopened.get("Work"), /not found/);
  await assert.rejects(reopened.delete("Work"), /not found/);
} finally {
  await reopened.close();
}
assert.equal(writes, 1);

// Reopening through either the backend or the shared client must not reapply migrations.
const shared = await openDatabase(dir);
try {
  const migrations = await readdir(
    new URL("../../src/core/database/prisma/migrations/", import.meta.url),
    { withFileTypes: true },
  );
  const applied = await shared.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    ORDER BY migration_name`;
  assert.deepEqual(
    applied.map((row) => row.migration_name),
    migrations
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(),
  );
  assert.equal(await shared.password.count(), 1);
} finally {
  await shared.$disconnect();
}
