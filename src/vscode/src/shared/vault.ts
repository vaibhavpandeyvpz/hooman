export type Store = "passwd" | "secret";
export interface Entry {
  name: string;
  username?: string | null;
  app?: string | null;
}
export type VaultAction = { store: Store } & (
  | { type: "list" }
  | { type: "copy" | "reference" | "delete"; name: string }
  | { type: "create" | "update"; entry: Entry; replace: boolean }
);
export interface VaultResult {
  entries?: Entry[];
  error?: string;
  notice?: string;
  saved?: boolean;
}
