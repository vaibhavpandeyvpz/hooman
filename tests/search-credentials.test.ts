import { assertInvalidInput } from "./fixtures/invalid-input.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { inferToolKind } from "../src/acp/utils/tool-kind.js";
import { getModeTools } from "../src/core/modes/definitions.js";
import { PasswordService } from "../src/core/passwords/index.js";
import { secrets } from "../src/core/secrets/index.js";
import { createCredentialSearchTool } from "../src/core/tools/credentials/index.js";

test("credential search returns fill references and applies one limit across stores", async (t) => {
  const close = t.mock.fn(async () => {});
  const open = t.mock.method(PasswordService, "open", async () => ({
    search: async (query: string) =>
      query === "work" ? ["Work", "Work-alt"] : [],
    close,
  }));
  const list = t.mock.method(secrets, "list", async () => [
    { service: "ask_user", name: "Work-token" },
    { service: "crypt", name: "encryption_key" },
  ]);
  const get = t.mock.method(secrets, "get", async () => {
    throw new Error("Unexpected vault read");
  });
  const tool = createCredentialSearchTool();
  assert.equal(tool.name, "search_credentials");
  assert.deepEqual(tool.toolSpec.inputSchema?.required, ["query"]);
  assert.equal(inferToolKind(tool.name), "search");
  assert.ok(getModeTools("agent")?.includes(tool.name));
  for (const input of [
    { query: " " },
    { query: "work", limit: 0 },
    { query: "work", limit: 21 },
    { query: "work", source_type: "other" },
    { query: "work", password: "forbidden" },
  ])
    await assertInvalidInput(tool, input);
  assert.equal(open.mock.callCount(), 0);
  assert.equal(list.mock.callCount(), 0);
  const secret = { source_type: "secret", source: "ask_user:Work-token" };
  const password = { source_type: "password", source: "Work" };
  assert.deepEqual(
    await tool.invoke({ query: " WORK ", source_type: "secret" }),
    { matches: [secret], totalMatches: 1 },
  );
  assert.equal(open.mock.callCount(), 0);
  assert.deepEqual(
    await tool.invoke({ query: "work", source_type: "password", limit: 1 }),
    { matches: [password], totalMatches: 2 },
  );
  assert.equal(list.mock.callCount(), 1);
  assert.deepEqual(await tool.invoke({ query: "work", limit: 2 }), {
    matches: [secret, password],
    totalMatches: 3,
  });
  assert.deepEqual(await tool.invoke({ query: "encryption_key" }), {
    matches: [],
    totalMatches: 0,
  });
  assert.equal(close.mock.callCount(), 3);
  assert.equal(get.mock.callCount(), 0);
});

test("credential search preserves partial results and hides storage failures", async (t) => {
  const close = t.mock.fn(async () => {});
  t.mock.method(PasswordService, "open", async () => ({
    search: async () => {
      throw new Error("private backend details");
    },
    close,
  }));
  const list = t.mock.method(secrets, "list", async () => [
    { service: "secret", name: "token" },
  ]);
  const tool = createCredentialSearchTool();
  assert.deepEqual(await tool.invoke({ query: "token" }), {
    matches: [{ source_type: "secret", source: "secret:token" }],
    totalMatches: 1,
    unavailable: ["password"],
  });
  assert.equal(close.mock.callCount(), 1);
  list.mock.mockImplementation(async () => {
    throw new Error("private OS details");
  });
  assert.deepEqual(await tool.invoke({ query: "token" }), {
    matches: [],
    totalMatches: 0,
    unavailable: ["password", "secret"],
  });
});
