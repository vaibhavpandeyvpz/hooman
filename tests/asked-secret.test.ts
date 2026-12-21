import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolContext } from "@strands-agents/sdk";
import { CredentialStore } from "credicrypt";
import { createAcpAskUserBackend } from "../src/acp/questions.js";
import {
  createAskUserTools,
  setAskUserBackend,
} from "../src/core/tools/ask-user.js";
import { SecretService, secrets } from "../src/core/secrets/index.js";
import { createFillCredentialTool } from "../src/core/tools/credentials/index.js";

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
    ":work",
    "github:",
    "github:work",
    "github-work:extra",
  ]) {
    await assert.rejects(ask(invalid));
  }
  const name = "github-work";
  const qualified = "ask_user:github-work";
  assert.deepEqual(await ask(name), {
    status: "answered",
    secret_name: qualified,
  });
  assert.equal(saved.get(name), sample);
  assert.deepEqual(await ask("github_token"), {
    status: "answered",
    secret_name: "ask_user:github_token",
  });
  assert.equal(saved.get("github_token"), sample);
  assert.equal((await secrets.get("ask_user", name))?.toString(), sample);
  controller.abort();
  assert.equal((await secrets.get("ask_user", name))?.toString(), sample);
  assert.equal(
    (await secrets.get("ask_user", "github_token"))?.toString(),
    sample,
  );
  saved.clear();
  const nextContext = {
    agent: {},
    toolUse: { toolUseId: "next" },
  } as ToolContext;
  const browser = {
    source_type: "secret",
    target_type: "browser",
    target: "#field",
  } as const;
  for (const invalid of [
    name,
    ":name",
    "service:",
    "service:name:extra",
    "ask_user--work",
    "crypt:encryption_key",
  ]) {
    await assert.rejects(
      createFillCredentialTool().invoke(
        { ...browser, source: invalid },
        nextContext,
      ),
    );
  }
  assert.deepEqual(
    await createFillCredentialTool().invoke(
      { ...browser, source: qualified },
      nextContext,
    ),
    { status: "secret_unavailable" },
  );
  assert.deepEqual(
    await createFillCredentialTool().invoke(
      {
        source_type: "secret",
        source: qualified,
        target_type: "desktop_app",
        target: "@s123:e1",
      },
      nextContext,
    ),
    { status: "secret_unavailable" },
  );
  await assert.rejects(
    createFillCredentialTool().invoke(
      {
        ...browser,
        source: qualified,
        field: "password",
      },
      nextContext,
    ),
  );
});

test("the secret service and fill tools accept other services", async (t) => {
  const set = t.mock.method(CredentialStore.prototype, "set", async () => {});
  const get = t.mock.method(CredentialStore.prototype, "get", async () => null);
  await secrets.set("another_service", "work", sample);
  assert.deepEqual(set.mock.calls[0]?.arguments, [
    "another_service",
    "work",
    sample,
  ]);
  await createFillCredentialTool().invoke({
    source_type: "secret",
    source: "another_service:work",
    target_type: "desktop_app",
    target: "@s123:e1",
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

test("injected secret backends validate names, respect cancellation, and return independent buffers", async () => {
  const saved = new Map<string, string>();
  const service = new SecretService({
    async get(namespace, name) {
      return saved.get(namespace + ":" + name) ?? null;
    },
    async set(namespace, name, value) {
      saved.set(namespace + ":" + name, value);
    },
  });
  await assert.rejects(service.set("bad:name", "work", sample));
  await assert.rejects(service.get("example", "bad:name"));
  await assert.rejects(
    service.set("example", "work", sample, AbortSignal.abort()),
    { name: "AbortError" },
  );
  assert.equal(saved.size, 0);
  assert.equal(await service.get("example", "work"), undefined);
  await service.set(" example ", " work ", sample);
  const value = await service.get("example", "work");
  assert.equal(value?.toString(), sample);
  value?.fill(0);
  assert.equal((await service.get("example", "work"))?.toString(), sample);
  assert.equal(await service.get("other", "work"), undefined);
});
