import { CredentialStore } from "creditcrypt";
import { z } from "zod";

export const secretNameSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (name) => !/^-|-$|--|[*\p{Cc}]/u.test(name),
    "Use a plain name without double hyphens, leading or trailing hyphens, asterisks or control characters.",
  )
  .describe(
    "Non-sensitive vault name, e.g. github_token. Never include the value.",
  );

async function openVault() {
  // Load the native binding only when the vault is requested.
  const { nativeBackend } = await import("creditcrypt/native");
  return new CredentialStore(nativeBackend(), "hooman");
}

export async function saveSecret(
  service: string,
  name: string,
  value: string,
  signal?: AbortSignal,
) {
  const vault = await openVault();
  signal?.throwIfAborted();
  await vault.set(
    secretNameSchema.parse(service),
    secretNameSchema.parse(name),
    value,
  );
}

export async function retrieveSecret(service: string, name: string) {
  const vault = await openVault();
  const value = await vault.get(
    secretNameSchema.parse(service),
    secretNameSchema.parse(name),
  );
  return value === null ? undefined : Buffer.from(value);
}
