import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KnowledgeStore } from "../src/core/knowledge/index.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("compounding organizational knowledge brain", () => {
  it("tracks compiled truth + timeline events and supersedes stale decisions with authority weight", () => {
    const store = new KnowledgeStore(":memory:");
    try {
      const oldDecision = store.upsertRecord({
        scope: "org",
        type: "decision",
        title: "Pricing tier limits",
        compiledTruth: "Pro plan includes 100 active links.",
        authority: "member",
        source: "slack:#pricing",
        actor: "member-1",
        tags: ["pricing", "pro"],
      });

      const newDecision = store.upsertRecord({
        scope: "org",
        type: "decision",
        title: "Pricing tier limits (updated)",
        compiledTruth: "Pro plan includes 500 active links effective Dec 2026.",
        authority: "owner",
        supersedesId: oldDecision.id,
        source: "decision:owner-confirmed",
        actor: "declan",
        tags: ["pricing", "pro"],
      });

      const oldEntity = store.getEntityWithTimeline(oldDecision.id);
      expect(oldEntity?.record.status).toBe("superseded");
      expect(oldEntity?.timeline.map((e) => e.eventType)).toEqual([
        "created",
        "superseded",
      ]);

      const searchRes = store.search("Pro plan active links");
      expect(searchRes.grounded).toBe(true);
      expect(searchRes.hits).toHaveLength(1);
      expect(searchRes.hits[0]?.record.id).toBe(newDecision.id);
      expect(searchRes.hits[0]?.citation.authority).toBe("owner");
    } finally {
      store.close();
    }
  });

  it("supports the flag-wrong -> owner-confirm correction loop and returns ungrounded when nothing matches", () => {
    const store = new KnowledgeStore(":memory:");
    try {
      const wrong = store.upsertRecord({
        scope: "org",
        type: "company",
        title: "Refund policy",
        compiledTruth: "Refunds are processed within 30 days.",
        authority: "inferred",
        source: "old-doc",
      });

      const flagged = store.flagWrong(
        wrong.id,
        "support-lead",
        "Policy changed to 14 days",
      );
      expect(flagged?.status).toBe("candidate");

      const corrected = store.confirmCorrection({
        recordId: wrong.id,
        correctedTruth:
          "Refunds are processed within 14 days for annual plans.",
        actor: "declan",
        authority: "owner",
      });

      expect(corrected.status).toBe("confirmed");
      expect(corrected.supersedesId).toBe(wrong.id);
      expect(corrected.tags).toContain("must-cite");

      const ungrounded = store.search("nonexistent quantum submarine");
      expect(ungrounded.grounded).toBe(false);
      expect(ungrounded.hits).toHaveLength(0);
      expect(ungrounded.message).toContain("don't have verified information");
    } finally {
      store.close();
    }
  });

  it("exports and re-imports human-readable Markdown vaults cleanly", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-vault-"));
    tempDirs.push(dir);
    const store1 = new KnowledgeStore(":memory:");
    const store2 = new KnowledgeStore(":memory:");
    try {
      store1.upsertRecord({
        scope: "project",
        type: "person",
        title: "Alex Rivera",
        compiledTruth: "Tech lead owning billing migrations.",
        authority: "lead",
        source: "org-directory",
        tags: ["billing", "lead"],
      });

      const exported = store1.exportMarkdownVault(dir);
      expect(exported).toBe(1);

      const imported = store2.importMarkdownVault(dir, "project");
      expect(imported).toBe(1);

      const res = store2.search("billing migrations");
      expect(res.grounded).toBe(true);
      expect(res.hits[0]?.record.title).toBe("Alex Rivera");
    } finally {
      store1.close();
      store2.close();
    }
  });
});
