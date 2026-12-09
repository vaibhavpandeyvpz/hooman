import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { ArtifactStore } from "../core/artifacts/index.js";
import { ExecutionLedger } from "../core/governance/index.js";
import { loadEffectiveHooks } from "../core/hooks/index.js";
import { KnowledgeStore } from "../core/knowledge/index.js";
import { listInstalledPacks } from "../core/packs/index.js";
import { loadEffectivePolicy } from "../core/policy/index.js";
import {
  knowledgeDbPath,
  ledgerDbPath,
  localArtifactsPath,
} from "../core/utils/paths.js";
import { loadDaemonProfiles } from "../daemon/profiles/index.js";
import { renderConsoleHtml } from "./ui.js";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const parsed = JSON.parse(
          Buffer.concat(chunks).toString("utf8"),
        ) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          resolve(parsed as Record<string, unknown>);
          return;
        }
      } catch {
        // ignore invalid json
      }
      resolve({});
    });
  });
}

export type ConsoleServerOptions = {
  cwd?: string;
  host?: string;
  port?: number;
  knowledgeDb?: string;
  ledgerDb?: string;
  artifactsDir?: string;
};

/**
 * Self-hosted local Enterprise/Operator Web Console bound strictly to
 * `127.0.0.1` by default, exposing spend, audit ledger, grounded entities with
 * 1-click correction, durable artifacts, and governance status.
 */
export function createConsoleServer(options: ConsoleServerOptions = {}) {
  const cwd = options.cwd ?? process.cwd();
  const kPath = options.knowledgeDb ?? knowledgeDbPath("project", cwd);
  const lPath = options.ledgerDb ?? ledgerDbPath();
  const aDir = options.artifactsDir ?? localArtifactsPath(cwd);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderConsoleHtml());
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/overview") {
      const kStore = new KnowledgeStore(kPath);
      const ledger = new ExecutionLedger(lPath);
      const artifacts = new ArtifactStore({
        dir: aDir,
        knowledgeDbPath: kPath,
      });
      try {
        const policy = loadEffectivePolicy({ cwd });
        const hooks = loadEffectiveHooks({ cwd });
        const todaySpend = ledger.spendForDay({});
        const recentEvents = ledger.query({ limit: 25 });
        const knowledgeCount = kStore.listRecords({ limit: 5000 }).length;
        const artifactCount = artifacts.list({ limit: 5000 }).length;
        sendJson(res, 200, {
          todaySpend,
          knowledgeCount,
          artifactCount,
          policyRules: policy.deny.length + policy.requireApproval.length,
          hookCount:
            hooks.PreToolUse.length +
            hooks.PostToolUse.length +
            hooks.Stop.length,
          recentEvents,
        });
      } finally {
        kStore.close();
        ledger.close();
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/knowledge") {
      const q = url.searchParams.get("q")?.trim() ?? "";
      const kStore = new KnowledgeStore(kPath);
      try {
        const records = q
          ? kStore.search(q, { limit: 25 }).hits.map((h) => h.record)
          : kStore.listRecords({ limit: 100 });
        sendJson(res, 200, { records });
      } finally {
        kStore.close();
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/knowledge/flag") {
      const body = await readJsonBody(req);
      const recordId = typeof body.recordId === "string" ? body.recordId : "";
      const reason =
        typeof body.reason === "string" ? body.reason : "Flagged in console";
      if (!recordId) {
        sendJson(res, 400, { error: "recordId is required" });
        return;
      }
      const kStore = new KnowledgeStore(kPath);
      try {
        const updated = kStore.flagWrong(recordId, "console-user", reason);
        sendJson(res, updated ? 200 : 404, { record: updated });
      } finally {
        kStore.close();
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/knowledge/correct") {
      const body = await readJsonBody(req);
      const recordId = typeof body.recordId === "string" ? body.recordId : "";
      const correctedTruth =
        typeof body.correctedTruth === "string" ? body.correctedTruth : "";
      if (!recordId || !correctedTruth.trim()) {
        sendJson(res, 400, {
          error: "recordId and correctedTruth are required",
        });
        return;
      }
      const kStore = new KnowledgeStore(kPath);
      try {
        const record = kStore.confirmCorrection({
          recordId,
          correctedTruth,
          actor: "console-owner",
          authority: "owner",
        });
        sendJson(res, 200, { record });
      } finally {
        kStore.close();
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/artifacts") {
      const artifacts = new ArtifactStore({
        dir: aDir,
        knowledgeDbPath: kPath,
      });
      sendJson(res, 200, { artifacts: artifacts.list({ limit: 100 }) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/governance") {
      const policy = loadEffectivePolicy({ cwd });
      const hooks = loadEffectiveHooks({ cwd });
      const packs = listInstalledPacks(cwd);
      const profiles = loadDaemonProfiles(`${cwd}/.hooman/profiles`);
      sendJson(res, 200, { policy, hooks, packs, profiles });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  });

  return {
    server,
    start: () =>
      new Promise<{ host: string; port: number }>((resolve) => {
        const host = options.host ?? "127.0.0.1";
        server.listen(options.port ?? 4173, host, () => {
          const addr = server.address();
          const port =
            addr && typeof addr === "object"
              ? addr.port
              : (options.port ?? 4173);
          resolve({ host, port });
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
