import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function run(args: string[], expected = "", failure?: RegExp) {
  const fixture = fileURLToPath(
    new URL("./fixtures/secret-cli.ts", import.meta.url),
  );
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", fixture, "secret", ...args],
    {
      input: "  sample 🧪  \r\n",
      encoding: "utf8",
    },
  );
  assert.equal(result.status, failure ? 1 : 0, result.stderr);
  assert.equal(result.stdout, expected);
  if (failure) assert.match(result.stderr, failure);
  else assert.equal(result.stderr, "");
  assert.doesNotMatch(result.stderr, /sample|initial value|masked answer/);
}

test("secret commands use qualified names and reveal values only on get", () => {
  run(["create", "new"]);
  run(["list"], "ask_user--work\nsecret--token\n");
  run(["search", "USER--WO"], "ask_user--work\n");
  run(["search", "masked"]);
  run(["get", "token"], "initial value");
  run(["update", "ask_user--work"]);
  run(["delete", "secret--token"]);
  run(["create", "token"], "", /already exists/);
  for (const command of ["update", "get", "delete"])
    run([command, "missing"], "", /not found/);
  run(["create", "failure"], "", /operation failed/);
});

test("secret commands exclude the encryption key", () => {
  run(["search", "crypt"]);
  for (const command of ["create", "get", "update", "delete"])
    run([command, "crypt--encryption_key"], "", /non-reserved/);
});
