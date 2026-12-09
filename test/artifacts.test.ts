import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArtifactStore,
  extractStructuredSections,
  writeCompactionHandoff,
} from "../src/core/artifacts/index.js";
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

describe("durable workflow artifacts & structured handoffs", () => {
  it("extracts structured sections and syncs them into KnowledgeStore on save", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-artifacts-"));
    tempDirs.push(dir);
    const dbPath = join(dir, "knowledge.sqlite");
    const store = new ArtifactStore({
      dir: join(dir, "artifacts"),
      knowledgeDbPath: dbPath,
    });

    const content = `# Weekly Ops Brief

## Summary
All systems green.

## Decisions
- Freeze pricing page copy until Q1 launch

## Follow-ups
- Alex: audit webhook retry backoff by Friday

## People
- Sarah Chen: leading SME pilot onboarding
`;

    const sections = extractStructuredSections(content);
    expect(sections.map((s) => s.type)).toEqual([
      "decision",
      "follow_up",
      "person",
    ]);

    const saved = store.save({
      type: "briefing",
      title: "Weekly Ops Brief",
      content,
      mode: "report-only",
      actor: "declan",
      tags: ["ops"],
    });

    expect(saved.type).toBe("briefing");
    expect(store.list({ type: "briefing" })).toHaveLength(1);

    const kStore = new KnowledgeStore(dbPath);
    try {
      const res = kStore.search("webhook retry backoff");
      expect(res.grounded).toBe(true);
      expect(res.hits[0]?.record.type).toBe("follow_up");
      expect(res.hits[0]?.record.source).toBe(`artifact:${saved.id}`);
    } finally {
      kStore.close();
    }
  });

  it("writes structured PreCompact handoff checkpoints on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-handoff-"));
    tempDirs.push(dir);
    const file = writeCompactionHandoff({
      cwd: dir,
      sessionId: "sess-123",
      goal: "Ship policy engine",
      completed: ["Implemented policy schema"],
      changedFiles: ["src/core/policy/evaluator.ts"],
      verifiedCommands: ["npm run test"],
      openBlockers: ["None"],
    });

    const text = readFileSync(file, "utf8");
    expect(text).toContain("# Session handoff: sess-123");
    expect(text).toContain("Ship policy engine");
    expect(text).toContain("src/core/policy/evaluator.ts");
  });
});
