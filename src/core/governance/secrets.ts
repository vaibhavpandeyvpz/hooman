const SENSITIVE_ENV_NAME =
  /^(?:HOOMAN_.*|.*(?:_API_KEY|_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY))$/i;

/**
 * Strips sensitive credential variables from child shell environments unless
 * explicitly allowlisted, preventing shell tool invocations from exfiltrating
 * provider API keys or internal tokens.
 */
export function sanitizeChildEnv(
  env: NodeJS.ProcessEnv = process.env,
  allowlist: readonly string[] = [],
): Record<string, string> {
  const allowed = new Set(allowlist.map((k) => k.trim()));
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      continue;
    }
    if (SENSITIVE_ENV_NAME.test(key) && !allowed.has(key)) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}
