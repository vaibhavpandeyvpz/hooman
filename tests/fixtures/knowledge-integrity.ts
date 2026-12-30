import assert from "node:assert/strict";
import { openDatabase } from "../../src/core/database/index.js";
import { PrismaKnowledgeStore } from "../../src/core/knowledge/store.js";

const dir = process.argv[2]!;
const store = new PrismaKnowledgeStore("graph", dir);
const node = (name: string) => ({ kind: "project", name });
const source = { kind: "file", locator: "topology.md", revision: "abc" };
const edge = async (a: string, b: string) =>
  (
    await store.record({
      subject: node(a),
      predicate: "links",
      target: node(b),
      source,
    })
  ).id;
// A triangle with a tail: both incoming and outgoing edges matter at A.
const ab = await edge("A", "B"),
  bc = await edge("B", "C"),
  ca = await edge("C", "A"),
  cd = await edge("C", "D"),
  de = await edge("D", "E"),
  ef = await edge("E", "F");
const ids = async (depth: number) =>
  (await store.graph("A", depth)).map((row) => row.id).sort();
assert.deepEqual(await ids(1), [ab, ca].sort());
assert.deepEqual(await ids(2), [ab, ca, bc, cd].sort());
assert.deepEqual(await ids(3), [ab, ca, bc, cd, de].sort());
assert.deepEqual(await ids(4), await ids(3));
assert.ok(!(await ids(3)).includes(ef));

await store.review({ id: ab, status: "confirmed", reason: "checked topology" });
const replacement = await store.record({
  subject: node("A"),
  predicate: "links",
  target: node("F"),
  source,
  supersedesId: ab,
});
const before = await store.history(ab),
  candidate = await store.history(replacement.id);
// Fail the final update after both audit rows and the predecessor update have run.
const db = await openDatabase(dir);
try {
  await db.$executeRaw`CREATE TRIGGER fail_confirmation BEFORE UPDATE OF status ON KnowledgeFact WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT, 'test confirmation failure'); END`;
  await assert.rejects(
    store.review({
      id: replacement.id,
      status: "confirmed",
      reason: "check atomicity",
    }),
  );
  assert.deepEqual(await store.history(ab), before);
  assert.deepEqual(await store.history(replacement.id), candidate);
} finally {
  await db.$disconnect();
}
await store.review({
  id: replacement.id,
  status: "rejected",
  reason: "incorrect edge",
});
const rejected = await store.history(replacement.id);
assert.equal(rejected.status, "rejected");
assert.ok(rejected.invalidatedAt);
assert.equal(
  rejected.events.find((event) => event.status === "rejected")?.reason,
  "incorrect edge",
);
assert.deepEqual(await ids(1), [ab, ca].sort());
assert.ok(
  !(await store.search("links")).some((row) => row.id === replacement.id),
);
await assert.rejects(
  store.review({ id: replacement.id, status: "confirmed", reason: "retry" }),
  /no longer open/,
);
assert.deepEqual(await store.history(ab), before);
