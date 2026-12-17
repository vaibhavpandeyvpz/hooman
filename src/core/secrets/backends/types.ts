import type { CredentialStore } from "creditcrypt";

export type SecretBackend = Pick<CredentialStore, "get" | "set"> &
  Partial<Pick<CredentialStore, "list" | "remove">>;

export class SecretError extends Error {}
