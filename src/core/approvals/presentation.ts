import { deriveProposals } from "./allowlist.js";

const sensitive =
  /api[_-]?key|token|secret|password|authorization|cookie|credential|accesskeyid|^headers$|^env$/i;

export function redactText(text: string) {
  return text
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [REDACTED]")
    .replace(
      /((?:password|token|secret|api[_-]?key)\s*[=:]\s*|--(?:token|password|api-key)\s+)(?:"[^"]*"|'[^']*'|[^\s&]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@");
}
function safeText(text: string) {
  return redactText(text).replace(/\p{Cc}/gu, " ");
}

export function approvalPreview(input: unknown, limit = 1024) {
  try {
    const text =
      JSON.stringify(input, (key, value: unknown) =>
        sensitive.test(key)
          ? "[REDACTED]"
          : typeof value === "string"
            ? safeText(value)
            : value,
      ) ?? "null";
    return text.length > limit ? text.slice(0, limit) + "…" : text;
  } catch {
    return "Input unavailable";
  }
}

// Use the same patterns as the persisted allowlist, including compound commands.
export function approvalScope(tool: string, input: unknown) {
  const patterns = deriveProposals(tool, input);
  if (patterns.includes("*")) return "all calls to " + tool;
  return tool + " · " + patterns.map(safeText).join(", ");
}
