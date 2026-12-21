import cliTruncate from "cli-truncate";
import type { Command } from "commander";

import {
  listCliSessions,
  type CliSessionSummary,
} from "../core/sessions/list-cli-sessions.js";

function formatSessionAge(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const deltaMs = Date.now() - date.getTime();
  if (!Number.isFinite(deltaMs)) {
    return "unknown";
  }
  if (deltaMs < 60_000) {
    return "just now";
  }
  const minutes = Math.floor(deltaMs / 60_000);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    return `${days}d ago`;
  }
  return date.toISOString().slice(0, 10);
}

function printSessionList(rows: CliSessionSummary[]): void {
  const headers = ["session", "updated", "title"] as const;
  const tableRows = rows.map((row) => ({
    session: row.sessionId,
    updated: formatSessionAge(row.updatedAt),
    title: row.title,
  }));
  const columns = process.stdout.isTTY ? process.stdout.columns : undefined;
  if (columns && tableRows.length) {
    const idWidth = Math.max(7, ...tableRows.map((row) => row.session.length));
    const ageWidth = Math.max(7, ...tableRows.map((row) => row.updated.length));
    if (columns - idWidth - ageWidth < 22) {
      for (const row of tableRows) {
        console.log(cliTruncate(row.title || "Untitled session", columns));
        console.log(
          row.session +
            (row.session.length + row.updated.length + 2 <= columns
              ? "  "
              : "\n") +
            row.updated,
        );
      }
      return;
    }
    for (const row of tableRows)
      row.title = cliTruncate(row.title, columns - idWidth - ageWidth - 4);
  }
  const widths = headers.map((header) =>
    Math.max(
      header.length,
      ...tableRows.map((row) => row[header as keyof typeof row].length),
    ),
  );
  const formatColumns = (values: string[]): string =>
    values
      .map((value, index) =>
        columns && index === 2
          ? value
          : value.padEnd(widths[index] ?? value.length),
      )
      .join("  ");

  console.log(formatColumns(headers.map((header) => header)));
  for (const row of tableRows) {
    console.log(formatColumns(headers.map((header) => row[header])));
  }
}

export function registerSessions(program: Command) {
  const sessions = program
    .command("sessions")
    .description("List and inspect saved CLI sessions.");

  sessions
    .command("list")
    .description("List saved sessions for the current project.")
    .action(async () => {
      const rows = await listCliSessions();
      if (rows.length === 0) {
        console.log("No saved sessions found.");
        return;
      }
      printSessionList(rows);
    });
}
