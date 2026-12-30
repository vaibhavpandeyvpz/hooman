import { createHash } from "node:crypto";
import { openDatabase, type PrismaClient } from "../database/index.js";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  recordSchema,
  reviewSchema,
  type Assertion,
  type Review,
} from "./schema.js";

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();
const include = {
  subject: true,
  object: true,
  evidence: { include: { source: true } },
} as const;
function active(): Prisma.KnowledgeFactWhereInput {
  const now = new Date();
  return {
    status: { in: ["candidate", "confirmed"] },
    AND: [
      { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
      { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
    ],
  };
}
export class PrismaKnowledgeStore {
  constructor(
    private readonly projectId: string,
    private readonly directory?: string,
  ) {}

  private async withDatabase<T>(operation: (db: PrismaClient) => Promise<T>) {
    const db = await openDatabase(this.directory);
    try {
      return await operation(db);
    } finally {
      await db.$disconnect();
    }
  }

  async record(input: Assertion) {
    const a = recordSchema.parse(input),
      projectId = this.projectId;
    return this.withDatabase((db) =>
      db.$transaction(async (tx) => {
        const entity = async (e: Assertion["subject"]) => {
          const kind = normalize(e.kind),
            key = normalize(e.name);
          const direct = await tx.knowledgeEntity.findUnique({
            where: { projectId_kind_key: { projectId, kind, key } },
          });
          const matches = direct
            ? [direct]
            : await tx.knowledgeEntity.findMany({
                where: { projectId, kind, aliases: { some: { name: key } } },
                take: 2,
              });
          if (matches.length > 1) throw Error("Ambiguous entity alias");
          const node =
            matches[0] ??
            (await tx.knowledgeEntity.create({
              data: { projectId, kind, key, name: e.name },
            }));
          for (const name of new Set(e.aliases?.map(normalize))) {
            const data = { projectId, entityId: node.id, name };
            await tx.knowledgeAlias.upsert({
              where: { projectId_entityId_name: data },
              create: data,
              update: {},
            });
          }
          return node;
        };
        const subjectId = (await entity(a.subject)).id,
          objectId =
            typeof a.target === "string" ? null : (await entity(a.target)).id,
          value = typeof a.target === "string" ? a.target : null;
        const predicate = normalize(a.predicate),
          validFrom = a.validFrom ? new Date(a.validFrom) : null,
          validUntil = a.validUntil ? new Date(a.validUntil) : null,
          supersedesId = a.supersedesId ?? null;
        if (validFrom && validUntil && validFrom >= validUntil)
          throw Error("Invalid validity interval");
        if (supersedesId)
          await tx.knowledgeFact.findFirstOrThrow({
            where: { projectId, id: supersedesId, subjectId, predicate },
          });
        const key = createHash("sha256")
          .update(
            JSON.stringify([
              subjectId,
              predicate,
              objectId,
              value,
              validFrom,
              validUntil,
              supersedesId,
            ]),
          )
          .digest("hex");
        const where = { projectId_key: { projectId, key } };
        let fact = await tx.knowledgeFact.findUnique({ where });
        if (!fact) {
          fact = await tx.knowledgeFact.create({
            data: {
              projectId,
              key,
              subjectId,
              predicate,
              objectId,
              value,
              validFrom,
              validUntil,
              supersedesId,
            },
          });
          await tx.knowledgeEvent.create({
            data: {
              projectId,
              factId: fact.id,
              status: "candidate",
              reason: "Recorded with evidence",
            },
          });
        }
        const { anchor = "", ...src } = a.source;
        const data = { projectId, ...src };
        const source = await tx.knowledgeSource.upsert({
          where: { projectId_kind_locator_revision: data },
          create: data,
          update: {},
        });
        const evidence = {
          projectId,
          factId: fact.id,
          sourceId: source.id,
          anchor,
        };
        await tx.knowledgeEvidence.upsert({
          where: { projectId_factId_sourceId_anchor: evidence },
          create: evidence,
          update: {},
        });
        return fact;
      }),
    );
  }
  async review(input: Review) {
    const { id, status, reason } = reviewSchema.parse(input),
      projectId = this.projectId;
    return this.withDatabase((db) =>
      db.$transaction(async (tx) => {
        const where = { projectId_id: { projectId, id } };
        const fact = await tx.knowledgeFact.findUniqueOrThrow({ where });
        if (fact.status === status) return fact;
        if (
          fact.status !== "candidate" &&
          !(fact.status === "confirmed" && status === "rejected")
        )
          throw Error("Fact is no longer open for review");
        if (status === "confirmed" && fact.supersedesId) {
          await tx.knowledgeFact.update({
            where: {
              projectId_id: { projectId, id: fact.supersedesId },
              status: { in: ["candidate", "confirmed"] },
            },
            data: { status: "superseded", invalidatedAt: new Date() },
          });
          await tx.knowledgeEvent.create({
            data: {
              projectId,
              factId: fact.supersedesId,
              status: "superseded",
              reason,
            },
          });
        }
        await tx.knowledgeEvent.create({
          data: { projectId, factId: id, status, reason },
        });
        return tx.knowledgeFact.update({
          where,
          data: {
            status,
            invalidatedAt: status === "rejected" ? new Date() : null,
          },
        });
      }),
    );
  }
  async history(id: string) {
    return this.withDatabase((db) =>
      db.knowledgeFact.findUniqueOrThrow({
        where: { projectId_id: { projectId: this.projectId, id } },
        include: {
          ...include,
          events: { orderBy: { recordedAt: "asc" } },
          successors: { select: { id: true } },
        },
      }),
    );
  }
  async search(query: string, limit = 8) {
    const tokens = query.match(/[\p{L}\p{N}]+/gu)?.slice(0, 24);
    if (!tokens?.length) return [];
    const match = tokens.map((t) => '"' + t + '"*').join(" OR "),
      projectId = this.projectId;
    return this.withDatabase(async (db) => {
      const ids = await db.$queryRaw<
        { id: string }[]
      >`SELECT f.id FROM KnowledgeSearch JOIN KnowledgeFact f ON f.projectId=KnowledgeSearch.projectId AND f.id=KnowledgeSearch.factId WHERE KnowledgeSearch MATCH ${match} AND f.projectId=${projectId} AND f.status IN ('candidate','confirmed') AND (f.validFrom IS NULL OR julianday(f.validFrom)<=julianday('now')) AND (f.validUntil IS NULL OR julianday(f.validUntil)>julianday('now')) ORDER BY f.status='confirmed' DESC,rank,f.id LIMIT ${Math.min(50, Math.max(1, limit))}`;
      const facts = await db.knowledgeFact.findMany({
        where: { projectId, id: { in: ids.map((x) => x.id) }, ...active() },
        include,
      });
      const byId = new Map(facts.map((f) => [f.id, f]));
      return ids.flatMap(({ id }) => byId.get(id) ?? []);
    });
  }
  async graph(name: string, depth = 2) {
    const projectId = this.projectId,
      key = normalize(name);
    return this.withDatabase(async (db) => {
      let frontier = (
        await db.knowledgeEntity.findMany({
          where: {
            projectId,
            OR: [{ key }, { aliases: { some: { name: key } } }],
          },
          take: 50,
        })
      ).map((x) => x.id);
      const seen = new Set(frontier);
      const facts = new Map<
        string,
        Prisma.KnowledgeFactGetPayload<{ include: typeof include }>
      >();
      for (
        let i = 0;
        i < Math.min(3, depth) && frontier.length && facts.size < 50;
        i++
      ) {
        const rows = await db.knowledgeFact.findMany({
          where: {
            projectId,
            ...active(),
            id: { notIn: [...facts.keys()] },
            OR: [
              { subjectId: { in: frontier } },
              { objectId: { in: frontier } },
            ],
          },
          include,
          take: 50 - facts.size,
          orderBy: { id: "asc" },
        });
        frontier = [];
        for (const row of rows) {
          facts.set(row.id, row);
          for (const id of [row.subjectId, row.objectId])
            if (id && !seen.has(id)) {
              seen.add(id);
              frontier.push(id);
            }
        }
      }
      return [...facts.values()];
    });
  }
}
export type KnowledgeStore = Pick<
  PrismaKnowledgeStore,
  "record" | "review" | "history" | "search" | "graph"
>;
