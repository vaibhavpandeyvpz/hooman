import { assertInvalidInput } from "./fixtures/invalid-input.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { inferToolKind } from "../src/acp/utils/tool-kind.js";
import { getModeTools } from "../src/core/modes/definitions.js";
import { PasswordService } from "../src/core/passwords/index.js";
import { createFillCredentialTool } from "../src/core/tools/credentials/index.js";

const login = { username: "alice@example.test", password: "  synthetic 🔒  " };
const name = "Work";
const browser = { target: "@e2", session: "work" };
const desktop = {
  ref: "@s1:e3",
  action: "set-value",
  session: "work",
} as const;

test("saved login fills require a field and only transfer the selected value", async (t) => {
  const close = t.mock.fn(async () => {});
  const get = t.mock.fn(
    async (_name: string, field: keyof typeof login) => login[field],
  );
  const open = t.mock.method(PasswordService, "open", async () => ({
    get,
    close,
  }));
  const observed: { target: unknown; text: string; buffer: Buffer }[] = [];
  async function fill(target: unknown, buffer: Buffer) {
    observed.push({ target, text: buffer.toString(), buffer });
    return { status: "succeeded" } as const;
  }
  const tool = createFillCredentialTool({ browser: fill, desktop: fill });
  assert.equal(tool.name, "fill_credential");
  assert.equal(inferToolKind(tool.name), "execute");
  assert.ok(getModeTools("agent")?.includes(tool.name));
  for (const device of [
    { target_type: "browser", ...browser },
    {
      target_type: "desktop_app",
      target: desktop.ref,
      action: desktop.action,
      session: desktop.session,
    },
  ] as const) {
    const input = { source_type: "password", source: name, ...device } as const;
    const before = open.mock.callCount();
    for (const extra of [
      {},
      { field: "app" },
      { field: "password", secret_cmd: "unused" },
    ]) {
      await assertInvalidInput(tool, { ...input, ...extra });
    }
    assert.equal(open.mock.callCount(), before);
    for (const field of ["username", "password"] as const) {
      assert.deepEqual(await tool.invoke({ ...input, field }), {
        status: "succeeded",
      });
      assert.deepEqual(get.mock.calls.at(-1)?.arguments, [name, field]);
      const result = observed.at(-1)!;
      assert.equal(result.text, login[field]);
      assert.deepEqual(
        result.target,
        device.target_type === "browser" ? browser : desktop,
      );
      assert.ok(result.buffer.every((byte) => byte === 0));
    }
  }
  assert.equal(get.mock.callCount(), 4);
  assert.equal(close.mock.callCount(), 4);
  assert.equal(observed.length, 4);
});

test("missing usernames never fall back to passwords and errors stay private", async (t) => {
  const close = t.mock.fn(async () => {});
  const get = t.mock.fn(async (_name: string, field: string) => {
    if (field === "username") throw new Error(login.username);
    return login.password;
  });
  t.mock.method(PasswordService, "open", async () => ({ get, close }));
  const sent: Buffer[] = [];
  const tool = createFillCredentialTool({
    browser: async (_target, value) => {
      sent.push(value);
      throw new Error(value.toString());
    },
  });
  const input = {
    source_type: "password",
    source: name,
    target_type: "browser",
    ...browser,
  } as const;
  assert.deepEqual(await tool.invoke({ ...input, field: "username" }), {
    status: "failed",
  });
  assert.equal(sent.length, 0);
  assert.equal(get.mock.callCount(), 1);
  assert.deepEqual(await tool.invoke({ ...input, field: "password" }), {
    status: "failed",
  });
  assert.equal(close.mock.callCount(), 2);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].every((byte) => byte === 0));
});
