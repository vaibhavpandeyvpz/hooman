import assert from "node:assert/strict";
import { join } from "node:path";
import { Config } from "../../src/core/config.js";
import {
  Agent,
  Model,
  type Message,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { openDatabase } from "../../src/core/database/index.js";
import {
  KnowledgeGraphPlugin,
  PrismaKnowledgeStore,
} from "../../src/core/knowledge/index.js";

const dir = process.argv[2]!;
const config = new Config(join(dir, "config.json"));
assert.equal(config.knowledge, true);
config.tryUpdate({ knowledge: false });
assert.equal(config.knowledge, false);
config.persist();
assert.equal(new Config(join(dir, "config.json")).knowledge, false);
const s = new PrismaKnowledgeStore("one", dir),
  other = new PrismaKnowledgeStore("two", dir);
const input = {
  subject: { kind: "project", name: "Hooman", aliases: ["HM"] },
  predicate: "uses",
  target: { kind: "database", name: "SQLite" },
  source: { kind: "file", locator: "schema.prisma", revision: "abc" },
};
const f = await s.record(input);
assert.equal((await s.record(input)).id, f.id);
assert.equal(
  (await s.record({ ...input, source: { ...input.source, revision: "def" } }))
    .id,
  f.id,
);
assert.equal((await s.history(f.id)).evidence.length, 2);
assert.equal((await s.history(f.id)).events.length, 1);
assert.equal((await s.graph("HM"))[0]?.id, f.id);
assert.equal((await s.search("sqlite"))[0]?.id, f.id);
assert.deepEqual(await other.search("sqlite"), []);
await assert.rejects(other.history(f.id));
const alien = await other.record(input);
// Bypass the store only to exercise the database's cross-project constraint.
const db = await openDatabase(dir);
try {
  await assert.rejects(
    db.knowledgeEvidence.create({
      data: {
        projectId: "two",
        factId: alien.id,
        sourceId: (await s.history(f.id)).evidence[0]!.sourceId,
      },
    }),
  );
} finally {
  await db.$disconnect();
}
await s.review({ id: f.id, status: "confirmed", reason: "verified" });
const next = await s.record({
  ...input,
  subject: { kind: "project", name: "HM" },
  target: "PostgreSQL",
  supersedesId: f.id,
});
await s.review({ id: next.id, status: "confirmed", reason: "updated schema" });
assert.deepEqual(await s.search("SQLite"), []);
assert.equal((await s.history(f.id)).status, "superseded");
assert.equal((await s.history(f.id)).events.length, 3);
assert.equal((await s.search("Postgr"))[0]?.id, next.id);
const past = await s.record({
  ...input,
  target: "expired",
  validUntil: "2020-01-01T00:00:00Z",
});
assert.deepEqual(await s.search("expired"), []);
assert.ok(!(await s.graph("HM")).some((x) => x.id === past.id));
await s.record({
  ...input,
  target: "current",
  validFrom: "2020-01-01T00:00:00Z",
  validUntil: "2099-01-01T00:00:00Z",
});
assert.equal((await s.search("current")).length, 1);
class Echo extends Model {
  requests: Message[][] = [];
  getConfig() {
    return {};
  }
  updateConfig() {}
  async *stream(messages: Message[]): AsyncIterable<ModelStreamEvent> {
    this.requests.push(messages);
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield { type: "modelContentBlockStartEvent" };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "textDelta", text: "OK" },
    };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  }
}
const model = new Echo();
const agent = new Agent({
  model,
  printer: false,
  plugins: [
    new KnowledgeGraphPlugin({
      store: s,
      extraction: {
        extract: async (text) => {
          assert.match(text, /Hooman/);
          return [
            {
              subject: input.subject,
              predicate: "built with",
              target: "TypeScript",
            },
          ];
        },
      },
    }),
  ],
});
await agent.invoke("What does Hooman use?");
assert.match(JSON.stringify(model.requests[0]), /PostgreSQL/);
assert.ok(agent.toolRegistry.get("knowledge_review"));
assert.equal((await s.search("TypeScript"))[0]?.status, "candidate");
const reopened = new PrismaKnowledgeStore("one", dir);
assert.equal((await reopened.history(next.id)).status, "confirmed");
// Eight complete citations would exceed the budget. Keep whole JSON lines, not fragments.
const budgetStore = new PrismaKnowledgeStore("budget", dir);
for (let i = 0; i < 8; i++)
  await budgetStore.record({
    subject: { kind: "project", name: "BudgetCheck" },
    predicate: "reports",
    target: `${i}${"x".repeat(3899)}`,
    source: { ...input.source, locator: "s".repeat(550) },
  });
const budgetModel = new Echo();
await new Agent({
  model: budgetModel,
  printer: false,
  plugins: [new KnowledgeGraphPlugin({ store: budgetStore })],
}).invoke("BudgetCheck");
const blocks = budgetModel.requests[0]!.flatMap((message) => message.content);
const recall = blocks.find(
  (block) =>
    block.type === "textBlock" &&
    block.text.startsWith("Project graph evidence"),
);
assert.ok(recall?.type === "textBlock");
assert.ok(recall.text.length <= 32_768 && recall.text.length > 30_000);
const citations = recall.text
  .split("\n")
  .slice(1)
  .map((line) => JSON.parse(line));
assert.equal(citations.length, 7);
assert.equal(new Set(citations.map((c) => c.id)).size, 7);
assert.ok(
  citations.every((c) => c.target.length === 3900 && c.source.length === 550),
);
