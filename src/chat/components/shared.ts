import { redactText } from "../../core/approvals/presentation.js";
import type { ChatLine } from "../types.js";
import { theme } from "../../core/theme.js";

export function lineColor(line: ChatLine): string {
  switch (line.role) {
    case "user":
      return theme.primary;
    case "assistant":
      return theme.secondary;
    case "thought":
      return theme.muted;
    case "tool":
      return theme.muted;
    case "system":
      if (line.title === "goal" || line.title === "steering") return theme.info;
      return theme.error;
    default:
      return theme.muted;
  }
}

export function truncLine(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 1)}…`;
}

export function compactInline(value: string, max = 120): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return truncLine(normalized, max);
}

// Only surface a short target on the summary line. Full arguments stay in the masked preview.
export function toolTarget(raw: string): string {
  try {
    const input = JSON.parse(raw);
    for (const field of ["path", "file_path", "command", "url", "query"]) {
      const value = input?.[field];
      if (typeof value === "string" && value.trim())
        return compactInline(redactText(value).replace(/\p{Cc}/gu, " "), 160);
    }
  } catch {
    /* Input can still be streaming. */
  }
  return "";
}

export function wrapTextToLines(text: string, width: number): string[] {
  const maxWidth = Math.max(20, width);
  return text.split("\n").flatMap((paragraph) => {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      return [""];
    }
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
      }
      current = word.length > maxWidth ? word.slice(0, maxWidth - 1) : word;
    }
    if (current) {
      lines.push(current);
    }
    return lines;
  });
}
