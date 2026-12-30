import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { performVaultAction } from "../src/vscode/src/vault-actions.js";
import { settingsDocument } from "../src/desktop/main/settings.js";
import { PendingEdits } from "../src/desktop/main/pending-edits.js";
import { browserUrl } from "../src/desktop/main/browser-url.js";
import {
  terminalRequest,
  browserRequest,
} from "../src/desktop/shared/ipc-contract.js";
import { NdjsonRpcConnection } from "../src/desktop/acp-client/transport.js";
import type { SessionUpdate } from "../src/desktop/shared/session-types.js";

test("Browser addresses and agent previews have distinct trust boundaries", () => {
  assert.equal(browserUrl("https://example.org/").protocol, "https:");
  assert.equal(browserUrl("http://127.0.0.1:4321/path", true).port, "4321");
  for (const url of [
    "file:///tmp/test",
    "javascript:alert(1)",
    "data:text/html,hi",
    "https://user:pass@example.org",
    "invalid",
  ])
    assert.throws(() => browserUrl(url));
  for (const url of [
    "https://example.org",
    "http://localhost:3000",
    "https://127.0.0.1:4321",
    "http://127.0.0.1",
    "http://127.0.0.1:4321@example.org",
  ])
    assert.throws(() => browserUrl(url, true));
  assert.equal(
    browserRequest.safeParse({
      type: "layout",
      projectId: "p",
      sessionId: "s",
      bounds: { x: -4, y: 0, width: 40, height: 10 },
    }).success,
    false,
  );
});

test("Only the host selects the project directory and shell", () => {
  const start = {
    type: "start",
    id: crypto.randomUUID(),
    projectId: "p",
    cols: 80,
    rows: 24,
  };
  assert.deepEqual(
    terminalRequest.parse({ ...start, cwd: "elsewhere", shell: "custom" }),
    start,
  );
  for (const bad of [
    { rows: 0 },
    { cols: 100000 },
    { id: "" },
    { type: "input" },
    { type: "ack", length: -1 },
  ])
    assert.equal(
      terminalRequest.safeParse({ ...start, ...bad }).success,
      false,
    );
});

test("Undo follows recorded agent edits and preserves intervening user edits", async (context) => {
  const root = await realpath(
    await mkdtemp(path.join(tmpdir(), "hooman edits ")),
  );
  context.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "project");
  await mkdir(cwd);
  const target = path.join(cwd, "document.txt");
  const edits = new PendingEdits();
  let id = 0;
  const track = (file: string, oldText: string | null, newText: string) => {
    const update: SessionUpdate = {
      sessionUpdate: "tool_call_update",
      status: "completed",
      toolCallId: String(++id),
      content: [{ type: "diff", path: file, oldText, newText }],
    };
    edits.track(update);
  };
  const pending = () => edits.list()[0];
  await writeFile(target, "second");
  await assert.rejects(edits.resolve(cwd, target, "undo"), /no longer pending/);
  track(target, "original", "first");
  track(target, "first", "second");
  assert.equal(pending()?.oldText, "original");
  await writeFile(target, "mine");
  await assert.rejects(edits.resolve(cwd, target, "undo"), /file changed/);
  assert.equal(await readFile(target, "utf8"), "mine");
  track(target, "mine", "third");
  assert.equal(pending()?.oldText, "mine");
  await writeFile(target, "third");
  await edits.resolve(cwd, target, "undo");
  assert.equal(await readFile(target, "utf8"), "mine");
  const outside = path.join(root, "outside.txt");
  await writeFile(outside, "keep");
  track(outside, null, "keep");
  await assert.rejects(edits.resolve(cwd, outside, "undo"), /in this project/);
  assert.equal(await readFile(outside, "utf8"), "keep");
  const created = path.join(cwd, "created.txt");
  await writeFile(created, "new");
  track(created, null, "new");
  await edits.resolve(cwd, created, "undo");
  await assert.rejects(readFile(created), { code: "ENOENT" });
});

test("ACP cancellation dismisses only the corresponding pending approval", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const signals: AbortSignal[] = [];
  const connection = new NdjsonRpcConnection(
    input,
    output,
    async (_method, _params, signal) => {
      signals.push(signal);
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    },
  );
  for (const id of [0, 1])
    input.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "session/request_permission",
        params: {},
      }) + "\n",
    );
  input.write(
    JSON.stringify({
      jsonrpc: "2.0",
      method: "$/cancel_request",
      params: { requestId: 0 },
    }) + "\n",
  );
  assert.deepEqual(
    signals.map((signal) => signal.aborted),
    [true, false],
  );
  connection.dispose();
  assert.ok(signals[1]?.aborted);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(output.readableLength, 0);
  input.end();
  output.end();
});

test("Revert checks all later edits before rewinding and keeps earlier pending edits", async (t) => {
  const root = await realpath(
    await mkdtemp(path.join(tmpdir(), "hooman rewind ")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = path.join(root, "note.txt");
  const created = path.join(root, "new.txt");
  const edits = new PendingEdits();
  function track(file: string, oldText: string | null, newText: string) {
    edits.track({
      sessionUpdate: "tool_call_update",
      toolCallId: "tool",
      content: [{ type: "diff", path: file, oldText, newText }],
    });
  }
  edits.begin("first");
  track(target, "zero", "one");
  edits.begin("second");
  track(target, "one", "two");
  edits.begin("third");
  track(target, "two", "three");
  track(created, null, "new");
  await writeFile(target, "three");
  await writeFile(created, "intervening change");
  let rewound = false;
  const rewind = async () => {
    rewound = true;
    return true;
  };
  await assert.rejects(edits.rewind(root, "second", rewind), /file changed/);
  assert.equal(rewound, false);
  assert.equal(await readFile(target, "utf8"), "three");
  await writeFile(created, "new");
  await assert.rejects(
    edits.rewind(root, "second", async () => false),
    /no longer/,
  );
  assert.equal(await readFile(target, "utf8"), "three");
  await edits.rewind(root, "second", rewind);
  assert.equal(rewound, true);
  assert.equal(await readFile(target, "utf8"), "one");
  await assert.rejects(readFile(created), { code: "ENOENT" });
  assert.deepEqual(edits.list(), [
    { path: target, oldText: "zero", newText: "one" },
  ]);
});

test("Desktop project settings preserve protected fields and isolate global settings", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "hooman config "));
  const original = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = path.join(cwd, "profile");
  t.after(async () => {
    if (original === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = original;
    await rm(cwd, { recursive: true, force: true });
  });
  const config = settingsDocument("config", cwd, true, {
    type: "saveProvider",
    providerType: "openai",
    fields: {
      name: "local",
      apiKey: "test-value",
      headers: JSON.stringify({ Authorization: "test-header" }),
    },
  });
  assert.ok("providers" in config);
  assert.doesNotMatch(JSON.stringify(config), /test-value|test-header/);
  assert.equal(config.scope, "project");
  assert.throws(
    () =>
      settingsDocument("config", cwd, true, {
        type: "saveVoice",
        voice: { decisions: [] },
      }),
    /global configuration/,
  );
  const fields = config.providers[0]!.fields;
  assert.equal(typeof JSON.parse(fields.headers!).Authorization, "string");
  settingsDocument("config", cwd, true, {
    type: "saveProvider",
    providerType: "openai",
    originalName: "local",
    fields: { ...fields, name: "updated" },
  });
  const saved = JSON.parse(await readFile(config.path, "utf8")).providers[0];
  assert.equal(saved.name, "updated");
  assert.equal(saved.options.apiKey, "test-value");
  assert.equal(saved.options.headers.Authorization, "test-header");
  const mcp = settingsDocument("mcp", cwd, true, {
    type: "saveServer",
    transportType: "stdio",
    fields: {
      name: "server",
      command: "example",
      env: JSON.stringify({ TOKEN: "test-token" }),
    },
  });
  assert.ok("servers" in mcp);
  assert.doesNotMatch(JSON.stringify(mcp), /test-token/);
  settingsDocument("mcp", cwd, true, {
    type: "saveServer",
    transportType: "stdio",
    originalName: "server",
    fields: { ...mcp.servers[0]!.fields, command: "changed" },
  });
  const server = JSON.parse(await readFile(mcp.path, "utf8")).mcpServers.server;
  assert.equal(server.env.TOKEN, "test-token");
  assert.equal(server.command, "changed");
  await assert.rejects(
    readFile(path.join(process.env.HOOMAN_HOME!, "config.json")),
    { code: "ENOENT" },
  );
});

test("Vault actions keep values out of arguments, prompts and renderer results", async () => {
  const calls: Array<{ args: string[]; input?: string }> = [];
  const copied: string[] = [];
  const host = {
    async run(args: string[], input?: string) {
      calls.push({ args, input });
      if (args[1] === "get") return "example-value";
      if (args[1] === "list")
        return JSON.stringify([
          {
            name: "example",
            username: "person",
            app: "local",
            password: "example-value",
          },
        ]);
      return "";
    },
    async copy(value: string) {
      copied.push(value);
    },
    async confirmDelete() {
      return false;
    },
    async ask(title: string) {
      assert.doesNotMatch(title, /example-value/);
      return "example-value";
    },
  };
  const created = await performVaultAction(
    {
      type: "create",
      store: "passwd",
      entry: { name: "example", username: "person" },
      replace: true,
    },
    host,
  );
  assert.ok(created.saved);
  assert.deepEqual(calls[0], {
    args: ["passwd", "create", "--username=person", "--", "example"],
    input: "example-value",
  });
  const entries = await performVaultAction(
    { type: "list", store: "passwd" },
    host,
  );
  const copy = await performVaultAction(
    { type: "copy", store: "passwd", name: "example" },
    host,
  );
  assert.doesNotMatch(
    JSON.stringify([created, entries, copy]),
    /example-value/,
  );
  await performVaultAction(
    { type: "reference", store: "secret", name: "api" },
    host,
  );
  assert.deepEqual(copied, ["example-value", "${secret:api}"]);
  await performVaultAction(
    { type: "delete", store: "passwd", name: "example" },
    host,
  );
  assert.equal(calls.length, 3);
});
