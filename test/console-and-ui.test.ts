import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createConsoleServer } from "../src/console/index.js";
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

describe("self-hosted local enterprise operator console", () => {
  it("serves overview, knowledge search, and 1-click correction endpoints on 127.0.0.1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-console-"));
    tempDirs.push(dir);
    const kDb = join(dir, "knowledge.sqlite");
    const lDb = join(dir, "ledger.sqlite");
    const aDir = join(dir, "artifacts");

    const seedStore = new KnowledgeStore(kDb);
    const seeded = seedStore.upsertRecord({
      scope: "org",
      type: "decision",
      title: "Support SLA",
      compiledTruth: "Response within 48 hours.",
      authority: "member",
      source: "handbook",
    });
    seedStore.close();

    const srv = createConsoleServer({
      cwd: dir,
      port: 0,
      knowledgeDb: kDb,
      ledgerDb: lDb,
      artifactsDir: aDir,
    });
    const { host, port } = await srv.start();
    try {
      const base = `http://${host}:${port}`;
      const htmlRes = await fetch(`${base}/`);
      expect(htmlRes.status).toBe(200);
      expect(await htmlRes.text()).toContain("Hooman Operator Console");

      const overview = (await (await fetch(`${base}/api/overview`)).json()) as {
        knowledgeCount: number;
      };
      expect(overview.knowledgeCount).toBe(1);

      const correctRes = await fetch(`${base}/api/knowledge/correct`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recordId: seeded.id,
          correctedTruth: "Response within 4 hours for enterprise plans.",
        }),
      });
      expect(correctRes.status).toBe(200);
      const correctedPayload = (await correctRes.json()) as {
        record: { compiledTruth: string; authority: string };
      };
      expect(correctedPayload.record.compiledTruth).toContain("4 hours");
      expect(correctedPayload.record.authority).toBe("owner");
    } finally {
      await srv.close();
    }
  });
});
