import assert from "node:assert/strict";
import { test } from "node:test";
import { CredentialStore } from "creditcrypt";
import { SecretService } from "../src/core/secrets/index.js";
import { CryptService, decrypt, encrypt } from "../src/core/utils/crypt.js";

test("shared encryption initializes one key and authenticates the context and ciphertext", async (t) => {
  let saved: string | null = null;
  let writes = 0;
  let reads = 0;
  t.mock.method(CredentialStore.prototype, "get", async () => {
    reads++;
    if (reads === 1) throw new Error("vault unavailable");
    return saved;
  });
  t.mock.method(
    CredentialStore.prototype,
    "set",
    async (service: string, name: string, value: string) => {
      assert.deepEqual([service, name], ["crypt", "encryption_key"]);
      saved = value;
      writes++;
    },
  );

  await assert.rejects(encrypt("sample", "notes:42"), /vault unavailable/);
  saved = "bad key";
  await assert.rejects(encrypt("sample", "notes:42"), /Invalid/);
  saved = null;
  await assert.rejects(decrypt(Buffer.alloc(28), "notes:42"), /Missing/);
  assert.equal(writes, 0);
  const value = "sample 🔏";
  const [first, second] = await Promise.all([
    encrypt(value, "notes:42"),
    encrypt(value, "notes:42"),
  ]);
  assert.equal(writes, 1);
  const initializedReads = reads;
  assert.notDeepEqual(first, second);
  assert.equal(await decrypt(first, "notes:42"), value);
  await assert.rejects(decrypt(first, "passwd:42"), /authenticate/);
  await assert.rejects(
    decrypt(first.subarray(0, 20), "notes:42"),
    /authenticate/,
  );

  assert.equal(await decrypt(second, "notes:42"), value);
  assert.equal(await decrypt(await encrypt("", "notes:44"), "notes:44"), "");
  const modified = Buffer.from(first);
  modified[0] = modified[0]! ^ 1;
  await assert.rejects(decrypt(modified, "notes:42"), /authenticate/);
  assert.equal(reads, initializedReads);
});

test("CryptService uses the injected vault and reuses its stored key across instances", async () => {
  let saved: string | null = null;
  const vault = new SecretService({
    async get() {
      return saved;
    },
    async set(_service, _name, value) {
      saved = value;
    },
  });
  const first = new CryptService(vault);
  assert.equal(saved, null);
  const data = await first.encrypt("sample", "test:record");
  const second = new CryptService(vault);
  assert.equal(await second.decrypt(data, "test:record"), "sample");
});
