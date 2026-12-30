import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Config } from "../src/core/mcp/config.js";
import { mcpOAuth, parseMcpFile } from "../src/core/mcp/types.js";
import schema from "../src/core/plugins/schemas/mcp.schema.json" with { type: "json" };
import {
  defaultMcpScaffold,
  deleteMcpServer,
  saveMcpServer,
} from "../src/vscode/src/settings-document.js";

const valid = new Ajv2020().compile(schema);
const $schema = "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json";
const remote = {
  type: "streamable-http",
  url: "https://example.com/mcp",
} as const;
const namespace = "com.vaibhavpandey.hooman";

test("global and overlay files require an explicit schema and validate before writing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-mcp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const global = join(dir, "mcp.json");
  const project = join(dir, ".hooman", "mcp.json");
  const config = new Config(global, {
    overlayPaths: [project],
    projectPath: project,
  });
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(read(global), { $schema, mcpServers: {} });
  assert.deepEqual(read(global), JSON.parse(defaultMcpScaffold()));
  config.add("one", {
    type: "sse",
    url: "http://localhost:8080/sse",
    extensions: { "org.example": { flag: true } },
  });
  config.addToPath(project, "two", {
    type: "stdio",
    command: "node",
    cwd: "./subdir",
  });
  assert.ok(valid(read(global)));
  assert.ok(valid(read(project)));
  const before = readFileSync(global, "utf8");
  assert.throws(
    () => config.update("one", { ...remote, url: "http://example.com" }),
    /HTTPS/,
  );
  assert.equal(readFileSync(global, "utf8"), before);
  assert.deepEqual(config.get("one")?.extensions, {
    "org.example": { flag: true },
  });
  writeFileSync(project, JSON.stringify({ mcpServers: {} }));
  assert.throws(() => config.reload(), /\$schema/);
});

test("rejects legacy shapes and invalid transport details in both local loaders", () => {
  const stdio = { type: "stdio", command: "node" };
  for (const input of [
    {},
    { mcpServers: {} },
    { $schema },
    { $schema: "https://example.org/unknown", mcpServers: {} },
    { $schema, mcpServers: {}, extra: true },
    ...[
      { command: "node" },
      { url: remote.url },
      { ...remote, oauth: {} },
      { ...stdio, cwd: "/tmp" },
      { ...stdio, cwd: "${PLUGIN_DATA}" },
      { ...stdio, env: { PLUGIN_ROOT: "." } },
      { ...remote, headers: { X: "1", x: "2" } },
      { ...remote, extensions: { "org.example": false } },
      {
        ...remote,
        extensions: { [namespace]: { oauth: { callbackPort: 0 } } },
      },
      { ...stdio, extensions: { [namespace]: { oauth: {} } } },
    ].map((bad) => ({ $schema, mcpServers: { bad } })),
  ]) {
    assert.throws(() => parseMcpFile(input));
    assert.throws(() =>
      saveMcpServer(JSON.stringify(input), undefined, "stdio", {
        name: "added",
        command: "node",
      }),
    );
  }
});

test("settings edits keep the OAuth namespace, unedited metadata and third-party data", () => {
  const clientMetadataUrl = "https://example.org/client.json";
  const other = {
    "org.example": { nested: [1, "two"] },
    [namespace]: { custom: true },
  };
  const original = JSON.stringify({
    $schema,
    mcpServers: {
      old: {
        ...remote,
        extensions: {
          ...other,
          [namespace]: { custom: true, oauth: { clientMetadataUrl } },
        },
      },
    },
  });
  const fields = {
    name: "new",
    url: remote.url,
    oauthEnabled: "yes",
    clientSecret: "${secret:demo:key}",
  };
  const saved = saveMcpServer(original, "old", "streamable-http", fields);
  assert.ok(valid(JSON.parse(saved)));
  const file = parseMcpFile(JSON.parse(saved));
  assert.deepEqual(Object.keys(file.mcpServers), ["new"]);
  const oauth = mcpOAuth(file.mcpServers.new);
  assert.equal(oauth?.clientMetadataUrl, clientMetadataUrl);
  assert.equal(oauth?.clientSecret, fields.clientSecret);
  const disabled = saveMcpServer(saved, "new", "streamable-http", {
    ...fields,
    oauthEnabled: "no",
  });
  assert.deepEqual(
    parseMcpFile(JSON.parse(disabled)).mcpServers.new.extensions,
    other,
  );
  assert.deepEqual(JSON.parse(deleteMcpServer(disabled, "new")), {
    $schema,
    mcpServers: {},
  });
});
