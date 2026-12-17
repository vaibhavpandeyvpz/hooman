import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { lock } from "proper-lockfile";
import { secrets, type SecretService } from "../secrets/index.js";

const keyId = ["crypt", "encryption_key"] as const;

export function isEncryptionKey([service, name]: readonly [string, string]) {
  return service === keyId[0] && name === keyId[1];
}

export class CryptError extends Error {}

type CanCreate = () => Promise<boolean>;
const ivLength = 12;
const tagLength = 16;

export class CryptService {
  #keyPromise?: Promise<Buffer>;

  constructor(private readonly vault: SecretService = secrets) {}

  private getKey(canCreate?: CanCreate) {
    // Share in-flight initialization and allow retries after vault failures.
    return (this.#keyPromise ??= this.loadKey(canCreate).catch((error) => {
      this.#keyPromise = undefined;
      throw error;
    }));
  }

  private async loadKey(canCreate?: CanCreate) {
    const read = () => this.vault.get(...keyId);
    let stored = await read();
    if (!stored && canCreate && (await canCreate())) {
      // The OS vault is shared across HOOMAN_HOME overrides.
      const release = await lock(homedir(), {
        lockfilePath: join(homedir(), ".hooman-crypt.lock"),
        retries: { retries: 8, minTimeout: 50, maxTimeout: 500 },
      });
      try {
        stored = await read();
        if (!stored) {
          const key = randomBytes(32);
          await this.vault.set(...keyId, key.toString("base64"));
          return key;
        }
      } finally {
        await release();
      }
    }
    if (!stored)
      throw new CryptError(
        "Missing encryption key. Restore the original vault key.",
      );
    const key = Buffer.from(stored.toString(), "base64");
    if (key.length !== 32 || key.toString("base64") !== stored.toString())
      throw new CryptError("Invalid encryption key.");
    return key;
  }

  // Wire format: random IV, authentication tag, ciphertext. Context is authenticated
  // separately so callers can bind a value to a specific purpose and record.
  async encrypt(
    value: string,
    context: string,
    canCreate: CanCreate = async () => true,
  ) {
    const key = await this.getKey(canCreate);
    const iv = randomBytes(ivLength);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(context));
    const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
  }

  /** Reading encrypted data must never create a replacement key. */
  async decrypt(data: Uint8Array, context: string) {
    const key = await this.getKey();
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        data.subarray(0, ivLength),
        { authTagLength: tagLength },
      );
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(data.subarray(ivLength, ivLength + tagLength));
      return Buffer.concat([
        decipher.update(data.subarray(ivLength + tagLength)),
        decipher.final(),
      ]).toString();
    } catch {
      throw new CryptError(
        "Cannot authenticate encrypted data. Check the vault key and stored value.",
      );
    }
  }
}

const crypt = new CryptService();
export const encrypt = crypt.encrypt.bind(crypt);
export const decrypt = crypt.decrypt.bind(crypt);
