import assert from "node:assert/strict";
import { Command } from "commander";
import { SecretService } from "../../src/core/secrets/index.js";
import { registerSecrets } from "../../src/cli/secret.js";

const records = new Map([
  ["secret--token", "initial value"],
  ["ask_user--work", "masked answer"],
  ["crypt--encryption_key", "reserved"],
]);

const service = new SecretService({
  async list() {
    return Array.from(records.keys(), (key) => {
      const [service, account] = key.split("--");
      return { service: service!, account: account! };
    });
  },
  async get(service, name) {
    return records.get(service + "--" + name) ?? null;
  },
  async set(service, name, value) {
    if (name === "failure") throw new Error(value);
    records.set(service + "--" + name, value);
  },
  async remove(service, name) {
    return records.delete(service + "--" + name);
  },
});

const program = new Command();
registerSecrets(program, service);
await program.parseAsync(process.argv);
assert.equal(records.get("crypt--encryption_key"), "reserved");
if (process.exitCode) {
  assert.equal(records.get("secret--token"), "initial value");
  assert.equal(records.size, 3);
} else {
  switch (process.argv[3]) {
    case "create":
      assert.equal(records.get("secret--new"), "  sample 🧪  ");
      break;
    case "update":
      assert.equal(records.get("ask_user--work"), "  sample 🧪  ");
      break;
    case "delete":
      assert.equal(records.has("secret--token"), false);
  }
}
