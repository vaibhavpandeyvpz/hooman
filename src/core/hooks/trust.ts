import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { trustedHooksJsonPath } from "../utils/paths.js";

function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function readTrustStore(storePath: string): Record<string, string> {
  if (!existsSync(storePath)) {
    return {};
  }
  try {
    const parsed = JSON.parse(readFileSync(storePath, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        entries[key] = value;
      }
    }
    return entries;
  } catch {
    return {};
  }
}

export function isProjectHooksTrusted(
  hooksFilePath: string,
  options?: { storePath?: string },
): boolean {
  if (
    process.env.HOOMAN_TRUST_HOOKS === "1" ||
    process.env.HOOMAN_TRUST_HOOKS?.toLowerCase() === "true"
  ) {
    return true;
  }
  if (!existsSync(hooksFilePath)) {
    return false;
  }
  const store = readTrustStore(options?.storePath ?? trustedHooksJsonPath());
  const normalized = resolve(hooksFilePath);
  const expected = store[normalized];
  if (!expected) {
    return false;
  }
  try {
    const actual = hashContent(readFileSync(normalized, "utf8"));
    return actual === expected;
  } catch {
    return false;
  }
}

/**
 * Marks a project `.hooman/hooks.json` file as trusted by pinning its SHA-256
 * digest in `~/.hooman/trusted-hooks.json`. If the file changes later, it must
 * be re-trusted before running.
 */
export function trustProjectHooks(
  hooksFilePath: string,
  options?: { storePath?: string },
): string {
  const normalized = resolve(hooksFilePath);
  const digest = hashContent(readFileSync(normalized, "utf8"));
  const storePath = options?.storePath ?? trustedHooksJsonPath();
  const store = readTrustStore(storePath);
  store[normalized] = digest;
  mkdirSync(dirname(storePath), { recursive: true });
  writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  return digest;
}
