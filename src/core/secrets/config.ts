import { readApiKey } from "./api-key.js";

const marker = "${secret:";

// Only config text is parsed. Never interpret references inside vault values.
export async function resolveCredential(value: string): Promise<string> {
  if (!value.includes(marker)) return value;
  const pieces = value.split(marker);
  let result = pieces.shift()!;
  for (const part of pieces) {
    const end = part.indexOf("}");
    if (end < 0 || part.slice(0, end).includes("{"))
      throw Error("Expected ${secret:service:name} in credential.");
    result +=
      (await readApiKey(part.slice(0, end))) + part.slice(end + 1);
  }
  return result;
}

export async function resolveValues(values: Record<string, string>) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(values).map(
        async ([key, value]) => [key, await resolveCredential(value)] as const,
      ),
    ),
  );
}

// Keep saved config and UI state reference-only. URLs and arbitrary model
// settings must never be able to interpolate vault contents.
export async function resolveCredentials<T extends object>(
  options: T,
): Promise<T> {
  const copy: Record<string, unknown> = { ...options } as Record<
    string,
    unknown
  >;
  for (const key of [
    "apiKey",
    "accessKeyId",
    "secretAccessKey",
    "sessionToken",
    "hfToken",
    "clientId",
    "clientSecret",
  ]) {
    const value = copy[key];
    if (typeof value === "string") copy[key] = await resolveCredential(value);
  }
  if (copy.headers)
    copy.headers = await resolveValues(copy.headers as Record<string, string>);
  return copy as T;
}
