import type { CredentialStore } from "credicrypt";

export type SecretBackend = Pick<CredentialStore, "get" | "set"> &
  Partial<Pick<CredentialStore, "list" | "remove">>;

export class SecretError extends Error {}
