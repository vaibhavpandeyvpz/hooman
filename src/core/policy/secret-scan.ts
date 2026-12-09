import type { SecretPattern } from "./schema.js";

export type SecretScanMatch = {
  name: string;
  redactedSample: string;
};

type CompiledPattern = {
  name: string;
  regex: RegExp;
};

const BUILTIN_SECRET_PATTERNS: readonly CompiledPattern[] = [
  { name: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    name: "GitHub Token",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  },
  {
    name: "GitHub Fine-Grained PAT",
    regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  },
  { name: "Anthropic API Key", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  {
    name: "OpenAI API Key",
    regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/,
  },
  { name: "Stripe Live Key", regex: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/ },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
  {
    name: "Private Key PEM",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    name: "Database URL with Credentials",
    regex:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:[^@\s/]+@[^\s/]+/i,
  },
];

/** Tools whose inputs are read-only queries/paths where scanning would only cause noise. */
const SKIP_SCAN_TOOLS = new Set([
  "read_file",
  "read_multiple_files",
  "list_directory",
  "directory_tree",
  "get_file_info",
  "grep",
  "search_memory",
  "search_tools",
  "activate_tools",
  "retrieve_offloaded_content",
  "think",
  "update_todos",
  "switch_mode",
]);

function redactMatch(raw: string): string {
  if (raw.length <= 10) {
    return "***";
  }
  return `${raw.slice(0, 4)}…${raw.slice(-3)}`;
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || value == null) {
    return;
  }
  if (typeof value === "string") {
    if (value.length >= 10) {
      out.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, out, depth + 1);
    }
    return;
  }
  if (typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectStrings(entry, out, depth + 1);
    }
  }
}

function compileCustomPatterns(
  customPatterns: readonly SecretPattern[],
): CompiledPattern[] {
  const compiled: CompiledPattern[] = [];
  for (const item of customPatterns) {
    try {
      compiled.push({ name: item.name, regex: new RegExp(item.pattern) });
    } catch {
      // Ignore invalid regex patterns in user config instead of crashing the session.
    }
  }
  return compiled;
}

/**
 * Scans tool call arguments for embedded secrets/credentials.
 * Never returns the raw matched secret — only the rule name and a heavily redacted sample.
 */
export function scanToolInputForSecrets(
  toolName: string,
  toolInput: unknown,
  customPatterns: readonly SecretPattern[] = [],
): SecretScanMatch | null {
  if (SKIP_SCAN_TOOLS.has(toolName)) {
    return null;
  }
  const strings: string[] = [];
  collectStrings(toolInput, strings);
  if (strings.length === 0) {
    return null;
  }

  const patterns = [
    ...BUILTIN_SECRET_PATTERNS,
    ...compileCustomPatterns(customPatterns),
  ];

  for (const text of strings) {
    for (const { name, regex } of patterns) {
      const match = regex.exec(text);
      if (match) {
        return {
          name,
          redactedSample: redactMatch(match[0]),
        };
      }
    }
  }

  return null;
}
