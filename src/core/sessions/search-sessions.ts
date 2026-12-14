import {
  compareSessionRecency,
  extractMessageText,
  listSessionDirectoryNames,
  readSessionSnapshot,
} from "./list-cli-sessions.js";

const EXCERPT_LENGTH = 200;
const MAX_TURNS_PER_SESSION = 3;

type Snapshot = NonNullable<Awaited<ReturnType<typeof readSessionSnapshot>>>;
type MessageExcerpt = {
  messageIndex: number;
  excerpt: string;
  matched: boolean;
};
type TurnMatch = {
  prompt: MessageExcerpt | null;
  response: MessageExcerpt | null;
};

export async function searchSessions(options: {
  root: string;
  sessionId: string;
  userId: string;
  query: string;
  scope: "all" | "title" | "messages";
  limit: number;
  signal?: AbortSignal;
}) {
  const { root, sessionId, userId, query, scope, limit, signal } = options;
  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "iu",
  );
  const hits = [];
  signal?.throwIfAborted();
  for (const candidate of await listSessionDirectoryNames(root)) {
    signal?.throwIfAborted();
    if (candidate === sessionId) continue;
    const snapshot = await readSessionSnapshot(root, candidate, signal);
    if (!snapshot || snapshot.userId !== userId) continue;

    const titleMatch =
      scope !== "messages" && snapshot.title
        ? excerptIfMatched(snapshot.title, pattern)
        : null;
    const turns =
      scope !== "title" ? matchTurns(snapshot.messages, pattern) : [];
    if (titleMatch || turns.length > 0) {
      hits.push({
        ...snapshot.summary,
        title: makeExcerpt(snapshot.summary.title),
        snapshotPath: snapshot.snapshotPath,
        titleMatch,
        turns,
      });
    }
  }
  signal?.throwIfAborted();
  hits.sort(compareSessionRecency);
  return {
    matches: hits.slice(0, limit).map(({ updatedAtMs: _, ...hit }) => hit),
    totalMatches: hits.length,
  };
}

function matchTurns(
  messages: Snapshot["messages"],
  pattern: RegExp,
): TurnMatch[] {
  const turns: TurnMatch[] = [];
  let prompt: MessageExcerpt | null = null;
  let response: MessageExcerpt | null = null;
  function finishTurn() {
    if (prompt?.matched || response?.matched) {
      turns.push({ prompt, response });
      if (turns.length > MAX_TURNS_PER_SESSION) turns.shift();
    }
    prompt = response = null;
  }

  for (const { role, content, index } of messages) {
    if (role !== "user" && role !== "assistant") continue;
    const text = extractMessageText(content).trim();
    if (!text) continue;
    const match = excerptIfMatched(text, pattern);
    const entry = {
      messageIndex: index,
      excerpt: match ?? makeExcerpt(text),
      matched: match !== null,
    };
    if (role === "user") {
      finishTurn();
      prompt = entry;
    } else if (entry.matched || !response?.matched) {
      // Prefer a matching response, otherwise keep the last assistant text as context.
      response = entry;
    }
  }
  finishTurn();
  return turns.reverse();
}

function excerptIfMatched(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text);
  return match ? makeExcerpt(text, match.index, match[0].length) : null;
}

function makeExcerpt(text: string, index = 0, length = 0): string {
  const padding = Math.max(0, Math.floor((EXCERPT_LENGTH - length) / 2));
  const start = Math.max(0, index - padding);
  const end = start + EXCERPT_LENGTH;
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}
