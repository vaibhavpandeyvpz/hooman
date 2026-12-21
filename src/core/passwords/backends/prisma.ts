import { openDatabase, type PrismaClient } from "../../database/index.js";
import {
  type PasswordBackend,
  type EncryptedPassword,
  PasswordError,
} from "./types.js";

export class PrismaPasswordBackend implements PasswordBackend {
  private constructor(private readonly db: PrismaClient) {}

  static async open(directory?: string) {
    return new PrismaPasswordBackend(await openDatabase(directory));
  }

  async list() {
    return this.db.password.findMany({
      select: { name: true, username: true, app: true },
    });
  }

  async get(name: string) {
    return this.db.password.findUnique({ where: { name } });
  }

  async create(name: string, data: EncryptedPassword) {
    try {
      await this.db.password.create({
        data: { ...data, name },
        select: { name: true },
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "P2002")
        throw new PasswordError("Entry already exists. Use passwd update.");
      throw error;
    }
  }

  async update(name: string, data: Partial<EncryptedPassword>) {
    const result = await this.db.password.updateMany({
      where: { name },
      data,
    });
    return result.count === 1;
  }

  async delete(name: string) {
    return (await this.db.password.deleteMany({ where: { name } })).count === 1;
  }

  close() {
    return this.db.$disconnect();
  }
}
