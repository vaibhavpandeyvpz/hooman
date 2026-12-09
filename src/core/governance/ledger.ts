import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ledgerDbPath } from "../utils/paths.js";

export const LEDGER_EVENT_TYPES = [
  "turn_start",
  "tool_call",
  "policy_deny",
  "hook_block",
  "approval",
  "artifact",
  "usage",
  "budget_halt",
] as const;

export type LedgerEventType = (typeof LEDGER_EVENT_TYPES)[number];

export type LedgerEventInput = {
  sessionId?: string;
  profileId?: string;
  actor?: string;
  eventType: LedgerEventType;
  toolName?: string;
  decision?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  metadata?: Record<string, unknown>;
  timestamp?: string;
};

export type LedgerEventRow = {
  id: string;
  timestamp: string;
  sessionId?: string;
  profileId?: string;
  actor?: string;
  eventType: LedgerEventType;
  toolName?: string;
  decision?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  metadata?: Record<string, unknown>;
};

type RawLedgerRow = {
  id: string;
  timestamp: string;
  session_id: string | null;
  profile_id: string | null;
  actor: string | null;
  event_type: LedgerEventType;
  tool_name: string | null;
  decision: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  metadata_json: string | null;
};

function mapRow(row: RawLedgerRow): LedgerEventRow {
  let metadata: Record<string, unknown> | undefined;
  if (row.metadata_json) {
    try {
      const parsed = JSON.parse(row.metadata_json) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      metadata = undefined;
    }
  }
  return {
    id: row.id,
    timestamp: row.timestamp,
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    ...(row.profile_id ? { profileId: row.profile_id } : {}),
    ...(row.actor ? { actor: row.actor } : {}),
    eventType: row.event_type,
    ...(row.tool_name ? { toolName: row.tool_name } : {}),
    ...(row.decision ? { decision: row.decision } : {}),
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    costUsd: row.cost_usd,
    ...(metadata ? { metadata } : {}),
  };
}

/**
 * Local-first immutable execution & spend ledger backed by Node 24 SQLite.
 */
export class ExecutionLedger {
  private readonly db: DatabaseSync;
  public readonly dbPath: string;

  public constructor(dbPath: string = ledgerDbPath()) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ledger_events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        session_id TEXT,
        profile_id TEXT,
        actor TEXT,
        event_type TEXT NOT NULL,
        tool_name TEXT,
        decision TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        metadata_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_ts ON ledger_events(timestamp);
      CREATE INDEX IF NOT EXISTS idx_ledger_profile ON ledger_events(profile_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_ledger_type ON ledger_events(event_type, timestamp);
    `);
  }

  public close(): void {
    this.db.close();
  }

  public record(input: LedgerEventInput): LedgerEventRow {
    const id = randomUUID();
    const timestamp = input.timestamp ?? new Date().toISOString();
    const inputTokens = input.inputTokens ?? 0;
    const outputTokens = input.outputTokens ?? 0;
    const costUsd = input.costUsd ?? 0;

    this.db
      .prepare(
        `INSERT INTO ledger_events (
           id, timestamp, session_id, profile_id, actor, event_type,
           tool_name, decision, input_tokens, output_tokens, cost_usd, metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        timestamp,
        input.sessionId ?? null,
        input.profileId ?? null,
        input.actor ?? null,
        input.eventType,
        input.toolName ?? null,
        input.decision ?? null,
        inputTokens,
        outputTokens,
        costUsd,
        input.metadata ? JSON.stringify(input.metadata) : null,
      );

    return {
      id,
      timestamp,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.profileId ? { profileId: input.profileId } : {}),
      ...(input.actor ? { actor: input.actor } : {}),
      eventType: input.eventType,
      ...(input.toolName ? { toolName: input.toolName } : {}),
      ...(input.decision ? { decision: input.decision } : {}),
      inputTokens,
      outputTokens,
      costUsd,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    };
  }

  public query(options?: {
    sinceIso?: string;
    profileId?: string;
    eventType?: LedgerEventType;
    limit?: number;
  }): LedgerEventRow[] {
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    if (options?.sinceIso) {
      clauses.push("timestamp >= ?");
      args.push(options.sinceIso);
    }
    if (options?.profileId) {
      clauses.push("profile_id = ?");
      args.push(options.profileId);
    }
    if (options?.eventType) {
      clauses.push("event_type = ?");
      args.push(options.eventType);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = options?.limit ?? 200;
    const rows = this.db
      .prepare(
        `SELECT * FROM ledger_events ${where} ORDER BY timestamp DESC LIMIT ?`,
      )
      .all(...args, limit) as RawLedgerRow[];
    return rows.map(mapRow);
  }

  public spendForDay(options: {
    datePrefix?: string;
    profileId?: string;
    actor?: string;
  }): { costUsd: number; inputTokens: number; outputTokens: number } {
    const day = options.datePrefix ?? new Date().toISOString().slice(0, 10);
    const clauses = ["timestamp LIKE ?"];
    const args: string[] = [`${day}%`];
    if (options.profileId) {
      clauses.push("profile_id = ?");
      args.push(options.profileId);
    }
    if (options.actor) {
      clauses.push("actor = ?");
      args.push(options.actor);
    }
    const row = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(cost_usd), 0) AS cost_usd,
           COALESCE(SUM(input_tokens), 0) AS input_tokens,
           COALESCE(SUM(output_tokens), 0) AS output_tokens
         FROM ledger_events
         WHERE ${clauses.join(" AND ")}`,
      )
      .get(...args) as {
      cost_usd: number;
      input_tokens: number;
      output_tokens: number;
    };
    return {
      costUsd: Number((row?.cost_usd ?? 0).toFixed(6)),
      inputTokens: row?.input_tokens ?? 0,
      outputTokens: row?.output_tokens ?? 0,
    };
  }
}
