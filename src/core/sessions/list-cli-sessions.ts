import { lstat, readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { TITLE_STATE_KEY } from "../state/session-title.js";
import { sessionsPath } from "../utils/paths.js";

const SNAPSHOT_FILE = "snapshot_latest.json";
const SKIPPED_DIRS = new Set(["acp", "offloaded-content"]);

type SnapshotMessage = {
  role?: unknown;
  content?: unknown;
};

type SnapshotData = {
  messages?: unknown;
  state?: Record<string, unknown>;
};

type SnapshotFile = {
  createdAt?: unknown;
  data?: SnapshotData;
};

export type CliSessionSummary = {
  sessionId: string;
  title: string;
  updatedAt: string;
  updatedAtMs: number;
  messageCount: number;
};

/**
 * List saved CLI sessions for the current project. Session storage is already
 * scoped per project (see {@link sessionsPath}), so every entry in the directory
 * belongs to this project — no per-session working-directory filtering needed.
 */
export async function listCliSessions(): Promise<CliSessionSummary[]> {
  const root = sessionsPath();
  const names = await listSessionDirectoryNames(root);
  const sessions: CliSessionSummary[] = [];

  await Promise.all(
    names.map(async (sessionId) => {
      const snapshot = await readSessionSnapshot(root, sessionId);
      if (snapshot) {
        sessions.push(snapshot.summary);
      }
    }),
  );

  sessions.sort(compareSessionRecency);
  return sessions;
}

/** Most recently updated session for the current project, if any. */
export async function latestCliSession(): Promise<CliSessionSummary | null> {
  const sessions = await listCliSessions();
  return sessions[0] ?? null;
}

export function compareSessionRecency(
  left: CliSessionSummary,
  right: CliSessionSummary,
): number {
  return (
    right.updatedAtMs - left.updatedAtMs ||
    left.sessionId.localeCompare(right.sessionId)
  );
}

export async function listSessionDirectoryNames(
  root: string,
): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

export async function readSessionSnapshot(
  root: string,
  sessionId: string,
  signal?: AbortSignal,
) {
  const snapshotPath = resolve(root, sessionId, SNAPSHOT_FILE);
  try {
    const fileStat = await lstat(snapshotPath);
    if (!fileStat.isFile()) {
      return null;
    }
    const raw = await readFile(snapshotPath, { encoding: "utf8", signal });
    const parsed = JSON.parse(raw) as SnapshotFile;
    const messages = asMessages(parsed.data?.messages);
    const title =
      snapshotStateTitle(parsed.data?.state) ?? deriveSessionTitle(messages);
    const updatedAtDate = deriveUpdatedAt(fileStat.mtime, parsed.createdAt);
    const summary: CliSessionSummary = {
      sessionId,
      title: title ?? "Untitled session",
      updatedAt: updatedAtDate.toISOString(),
      updatedAtMs: updatedAtDate.getTime(),
      messageCount: messages.length,
    };
    return {
      summary,
      title,
      messages,
      snapshotPath,
      userId: parsed.data?.state?.userId,
    };
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

function snapshotStateTitle(state: unknown): string | null {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return null;
  }
  const value = (state as Record<string, unknown>)[TITLE_STATE_KEY];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

type IndexedMessage = SnapshotMessage & { index: number };

function asMessages(value: unknown): IndexedMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item: unknown, index) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? [{ ...item, index }]
      : [],
  );
}

function deriveSessionTitle(messages: SnapshotMessage[]): string | null {
  for (const message of messages) {
    if (message.role !== "user") {
      continue;
    }
    const text = extractMessageText(message.content).trim();
    if (!text) {
      continue;
    }
    const firstLine = text.split(/\r?\n/, 1)[0]?.trim() ?? "";
    if (!firstLine) {
      continue;
    }
    return firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine;
  }
  return null;
}

export function extractMessageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === "string") {
      parts.push(block);
      continue;
    }
    if (!block || typeof block !== "object") {
      continue;
    }
    const textValue = (block as { text?: unknown }).text;
    if (typeof textValue === "string") {
      parts.push(textValue);
    }
  }
  return parts.join("\n");
}

function deriveUpdatedAt(fileMtime: Date, snapshotCreatedAt: unknown): Date {
  if (!Number.isNaN(fileMtime.getTime())) {
    return fileMtime;
  }
  if (typeof snapshotCreatedAt === "string") {
    const parsed = new Date(snapshotCreatedAt);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date(0);
}
