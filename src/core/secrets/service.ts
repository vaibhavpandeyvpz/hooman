import { type SecretBackend, SecretError } from "./backends/types.js";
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
  const { NativeSecretBackend } = await import("./backends/index.js");
  return new NativeSecretBackend();
}

export class SecretService {
  #vault?: Promise<SecretBackend>;

  constructor(backend?: SecretBackend) {
    if (backend) this.#vault = Promise.resolve(backend);
  }

  private vault() {
    return (this.#vault ??= openVault().catch((error) => {
      this.#vault = undefined;
      throw error;
    }));
  }

  async list() {
    const vault = await this.vault();
    if (!vault.list)
      throw new SecretError("This vault does not support listing secrets.");
    return (await vault.list()).map(({ service, account }) => ({
      service,
      name: account,
    }));
  }

  async search(query: string) {
    const needle = query.toLowerCase();
    return (await this.list()).filter(({ service, name }) =>
      (service + "--" + name).toLowerCase().includes(needle),
    );
  }

  async create(service: string, name: string, value: string) {
    await this.write(service, name, value, "create");
  }

  async update(service: string, name: string, value: string) {
    await this.write(service, name, value, "update");
  }

  private async write(
    service: string,
    name: string,
    value: string,
    mode: "create" | "update",
  ) {
    const current = await this.get(service, name);
    current?.fill(0);
    if (mode === "create" && current !== undefined)
      throw new SecretError("Secret already exists. Use secret update.");
    if (mode === "update" && current === undefined)
      throw new SecretError("Secret not found.");
    await this.set(service, name, value);
  }

  async delete(service: string, name: string) {
    const namespace = secretNameSchema.parse(service);
    const account = secretNameSchema.parse(name);
    const vault = await this.vault();
    if (!vault.remove)
      throw new SecretError("This vault does not support deleting secrets.");
    if (!(await vault.remove(namespace, account)))
      throw new SecretError("Secret not found.");
  }

  async set(
    service: string,
    name: string,
    value: string,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const namespace = secretNameSchema.parse(service);
    const account = secretNameSchema.parse(name);
    const vault = await this.vault();
    signal?.throwIfAborted();
    await vault.set(namespace, account, value);
  }

  /** Returns an independent buffer that callers can wipe after use. */
  async get(service: string, name: string): Promise<Buffer | undefined> {
    const namespace = secretNameSchema.parse(service);
    const account = secretNameSchema.parse(name);
    const vault = await this.vault();
    const value = await vault.get(namespace, account);
    return value === null ? undefined : Buffer.from(value);
  }
}

export const secrets = new SecretService();
