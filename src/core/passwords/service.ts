import { encrypt, decrypt, CryptError } from "../utils/crypt.js";
import {
  type PasswordBackend,
  type PasswordFields,
  PasswordError,
} from "./backends/types.js";

export type PasswordField = "password" | keyof PasswordFields;

export class PasswordService {
  private constructor(private readonly backend: PasswordBackend) {}

  static async open(backend?: PasswordBackend) {
    if (!backend) {
      const { PrismaPasswordBackend } = await import("./backends/index.js");
      backend = await PrismaPasswordBackend.open();
    }
    return new PasswordService(backend);
  }

  async listMetadata() {
    return (await this.backend.list())
      .map(({ name, username, app }) => ({ name, username, app }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async list() {
    return (await this.backend.list()).map((row) => row.name).sort();
  }

  async search(query: string) {
    const term = query.toLowerCase();
    const matches = (value: string) => value.toLowerCase().includes(term);
    return (await this.backend.list())
      .filter(
        ({ name, username, app }) =>
          matches(name) ||
          (username && matches(username)) ||
          (app && matches(app)),
      )
      .map((row) => row.name)
      .sort();
  }

  private fields({ username, app }: PasswordFields) {
    for (const value of [username, app]) {
      if (
        value != null &&
        (!value.trim() || /[\p{Cc}]/u.test(value) || !value.isWellFormed())
      )
        throw new PasswordError(
          "Use a nonempty username or app without control characters.",
        );
    }
    return { username, app };
  }

  private async encryptPassword(name: string, value: string) {
    if (!name.trim() || /[\p{Cc}]/u.test(name) || !name.isWellFormed())
      throw new PasswordError(
        "Use a nonempty entry name without control characters.",
      );
    if (!value || !value.isWellFormed())
      throw new PasswordError("Enter a nonempty password.");
    try {
      return await encrypt(
        value,
        "passwd:" + name,
        async () => (await this.backend.list()).length === 0,
      );
    } catch (error) {
      if (error instanceof CryptError) throw new PasswordError(error.message);
      throw error;
    }
  }

  async create(name: string, password: string, fields: PasswordFields = {}) {
    await this.backend.create(name, {
      ciphertext: await this.encryptPassword(name, password),
      ...this.fields(fields),
    });
  }

  async get(name: string, field: PasswordField = "password") {
    const row = await this.backend.get(name);
    if (!row) throw new PasswordError("Password entry not found.");
    if (field !== "password") {
      const value = row[field];
      if (value == null)
        throw new PasswordError("This entry has no " + field + ".");
      return value;
    }
    try {
      return await decrypt(row.ciphertext, "passwd:" + name);
    } catch (error) {
      if (error instanceof CryptError) throw new PasswordError(error.message);
      throw error;
    }
  }

  async update(name: string, password?: string, fields: PasswordFields = {}) {
    if (
      password === undefined &&
      fields.username === undefined &&
      fields.app === undefined
    )
      throw new PasswordError("Provide a password, username, or app.");
    const data = {
      ciphertext:
        password === undefined
          ? undefined
          : await this.encryptPassword(name, password),
      ...this.fields(fields),
    };
    if (!(await this.backend.update(name, data)))
      throw new PasswordError("Password entry not found.");
  }

  async delete(name: string) {
    if (!(await this.backend.delete(name)))
      throw new PasswordError("Password entry not found.");
  }

  async close() {
    await this.backend.close();
  }
}
