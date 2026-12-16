import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolContext } from "@strands-agents/sdk";
import { CredentialStore } from "creditcrypt";
import { createAcpAskUserBackend } from "../src/acp/questions.js";
import {
  createAskUserTools,
  setAskUserBackend,
} from "../src/core/tools/ask-user.js";
import { retrieveSecret, saveSecret } from "../src/core/utils/secrets.js";
import {
  createFillSecretBrowserTool,
  createFillSecretDesktopTool,
} from "../src/core/tools/credentials/index.js";

const sample = " synthetic 🧪\n";

test("masked answers are reusable native credentials", async (t) => {
  const saved = new Map<string, string>();
  t.mock.method(
    CredentialStore.prototype,
    "set",
    async (service: string, account: string, value: string) => {
      assert.equal(service, "ask_user");
      saved.set(account, value);
    },
  );
  t.mock.method(
    CredentialStore.prototype,
    "get",
    async (service: string, account: string) => {
      assert.equal(service, "ask_user");
      return saved.get(account) ?? null;
    },
  );
  const controller = new AbortController();
  const context = {
    agent: {},
    toolUse: { toolUseId: "test" },
    cancelSignal: controller.signal,
  } as ToolContext;
  const backend = createAcpAskUserBackend(
    {
      request: async (method: string, params: { question: string }) => {
        assert.match(params.question, /github-work|github_token/);
        assert.equal(method, "_hoomanjs/ask_secret_v2");
        return { answer: sample };
      },
    } as never,
    "session",
    true,
  );
  setAskUserBackend(context.agent, backend);
  const ask = (name: string) =>
    createAskUserTools()[0]!.invoke(
      { question: "Password?", secret_name: name },
      context,
    );
  for (const invalid of [
    "",
    "--work",
    "github--",
    "github--work",
    "github-work--extra",
  ]) {
    await assert.rejects(ask(invalid));
  }
  const name = "github-work";
  const qualified = "ask_user--github-work";
  assert.deepEqual(await ask(name), {
    status: "answered",
    secret_name: qualified,
  });
  assert.equal(saved.get(name), sample);
  assert.deepEqual(await ask("github_token"), {
    status: "answered",
    secret_name: "ask_user--github_token",
  });
  assert.equal(saved.get("github_token"), sample);
  assert.equal((await retrieveSecret("ask_user", name))?.toString(), sample);
  controller.abort();
  assert.equal((await retrieveSecret("ask_user", name))?.toString(), sample);
  assert.equal(
    (await retrieveSecret("ask_user", "github_token"))?.toString(),
    sample,
  );
  saved.clear();
  const nextContext = {
    agent: {},
    toolUse: { toolUseId: "next" },
  } as ToolContext;
  for (const invalid of [name, "--name", "service--", "service--name--extra"]) {
    await assert.rejects(
      createFillSecretBrowserTool().invoke(
        { secret_name: invalid, browser: { target: "#field" } },
        nextContext,
      ),
    );
  }
  assert.deepEqual(
    await createFillSecretBrowserTool().invoke(
      { secret_name: qualified, browser: { target: "#field" } },
      nextContext,
    ),
    { status: "secret_unavailable" },
  );
  assert.deepEqual(
    await createFillSecretDesktopTool().invoke(
      { secret_name: qualified, desktop: { ref: "@s123:e1" } },
      nextContext,
    ),
    { status: "secret_unavailable" },
  );
  await assert.rejects(
    createFillSecretBrowserTool().invoke(
      {
        secret_name: qualified,
        secret_cmd: "unused",
        browser: { target: "#field" },
      },
      nextContext,
    ),
  );
});

test("the vault helpers and fill tools accept other services", async (t) => {
  const set = t.mock.method(CredentialStore.prototype, "set", async () => {});
  const get = t.mock.method(CredentialStore.prototype, "get", async () => null);
  await saveSecret("another_service", "work", sample);
  assert.deepEqual(set.mock.calls[0]?.arguments, [
    "another_service",
    "work",
    sample,
  ]);
  await createFillSecretDesktopTool().invoke({
    secret_name: "another_service--work",
    desktop: { ref: "@s123:e1" },
  });
  assert.deepEqual(get.mock.calls[0]?.arguments, ["another_service", "work"]);
});

test("vault errors cannot leak masked answers or trigger file fallback", async (t) => {
  t.mock.method(CredentialStore.prototype, "set", async () => {
    throw new Error(sample);
  });
  const remove = t.mock.method(
    CredentialStore.prototype,
    "remove",
    async () => false,
  );
  const context = { agent: {}, toolUse: { toolUseId: "test" } } as ToolContext;
  setAskUserBackend(context.agent, {
    supportsSecret: true,
    ask: async () => ({ kind: "answered", answer: sample }),
  });
  assert.deepEqual(
    await createAskUserTools()[0]!.invoke(
      { question: "Password?", secret_name: "github-work" },
      context,
    ),
    { status: "secret_input_failed" },
  );
  assert.equal(remove.mock.callCount(), 0);
});
