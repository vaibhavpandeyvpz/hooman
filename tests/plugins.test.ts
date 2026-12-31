import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  Agent,
  Model,
  tool,
  InterventionActions,
  InterventionHandler,
  type Message,
  type StreamOptions,
  type ModelStreamEvent,
} from "@strands-agents/sdk";
import { z } from "zod";
import {
  loadPlugin,
  PluginRegistry,
  pluginServers,
} from "../src/core/plugins/index.js";
import { CommandHooks, hooksFor } from "../src/core/agent/command-hooks.js";
import hookSchema from "../src/core/plugins/schemas/hooks.schema.json" with { type: "json" };
import {
  ChatTurnSteeringController,
  createChatTurnSteeringIntervention,
} from "../src/core/agent/turn-steering.js";
import { hookEvents } from "../src/core/agent/hook-config.js";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { createAgentSkillsPlugin } from "../src/core/skills/plugin.js";
import { secrets } from "../src/core/secrets/index.js";
import {
  Config,
  createMcpOAuthService,
  createMcpManager,
} from "../src/core/mcp/index.js";
import { Config as AgentConfig } from "../src/core/config.js";
import {
  createSubagentRegistry,
  createSubagentTools,
} from "../src/core/subagents/index.js";

const schema = (name: string) =>
  `https://agent-plugins.org/schemas/1.1.0/${name}.schema.json`;

const ajv = new Ajv2020().addSchema(hookSchema);
function readEvents(data: string) {
  return readFileSync(join(data, "events"), "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const event = JSON.parse(line);
      const name = event.hook_event_name;
      const key = name[0].toLowerCase() + name.slice(1) + "Input";
      const validate = ajv.getSchema(hookSchema.$id + "#/$defs/" + key);
      assert.ok(validate && validate(event), ajv.errorsText(validate?.errors));
      return event;
    });
}
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "hooman-plugin-test-"));
  const home = join(dir, "home");
  const previous = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const src = join(dir, "src");
  const write = (name: string, data: object) =>
    writeFileSync(
      join(src, name + ".json"),
      JSON.stringify({ $schema: schema(name), ...data }),
    );
  mkdirSync(join(src, "skills", "brief"), { recursive: true });
  write("plugin", { name: "demo", version: "1" });
  writeFileSync(
    join(src, "skills", "brief", "SKILL.md"),
    "---\nname: brief\ndescription: Summarize\n---\nSummarize this.",
  );
  return { dir, home, src, write, registry: new PluginRegistry(dir) };
}

const namespace = "com.vaibhavpandey.hooman";
const specialist = `---
name: Findings Reviewer
description: Review the supplied evidence.
inherit: false
readOnly: true
---

Review for {{name}}. Keep {{llm.providerOptions}} literal.`;

test("only namespaced Markdown contributes subagents and errors stay local", (t) => {
  const { src, dir, write } = setup(t);
  write("plugin", {
    name: "demo",
    extensions: { "org.example": { agents: ["ignored"] } },
  });
  for (const prefix of ["", "org.example", namespace]) {
    const folder = join(src, prefix, "agents");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "research.md"), specialist);
  }
  const agents = join(src, namespace, "agents");
  mkdirSync(join(agents, "nested"));
  writeFileSync(join(agents, "nested", "ignored.md"), specialist);
  writeFileSync(
    join(agents, "invalid.md"),
    specialist.replace("readOnly: true", "readOnly: false"),
  );
  writeFileSync(join(agents, "missing.md"), "No frontmatter");
  writeFileSync(
    join(agents, "wrong-format.md"),
    specialist.replace("---", "---js"),
  );
  const plugin = loadPlugin(src);
  assert.deepEqual(
    plugin.subagents.map((a) => a.id),
    ["demo:research"],
  );
  assert.equal(plugin.skills.length, 1);
  assert.equal(plugin.diagnostics.length, 3);
  assert.match(plugin.diagnostics.join("\n"), /agents\/wrong-format.md/);
  assert.match(plugin.diagnostics.join("\n"), /agents\/invalid.md/);
  assert.match(plugin.diagnostics.join("\n"), /agents\/missing.md/);

  const other = join(dir, "symlink-test");
  mkdirSync(join(other, namespace), { recursive: true });
  writeFileSync(
    join(other, "plugin.json"),
    JSON.stringify({ $schema: schema("plugin"), name: "outside" }),
  );
  symlinkSync(agents, join(other, namespace, "agents"), "junction");
  const invalid = loadPlugin(other);
  assert.deepEqual(invalid.subagents, []);
  assert.match(invalid.diagnostics.join("\n"), /escapes/);
});

test("installed specialists use the existing Strands launcher and read-only tool set", async (t) => {
  const { src, dir, write, registry } = setup(t);
  const folder = join(src, namespace, "agents");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "research.md"), specialist);
  assert.equal((await registry.install(src)).entry.enabled, true);
  write("plugin", { name: "other" });
  writeFileSync(
    join(folder, "research.md"),
    specialist.replace("inherit: false", "inherit: true"),
  );
  await registry.install(src);
  const config = new AgentConfig(join(dir, "config.json"));
  config.update({ name: "Nova" });
  const tools = ["think", "shell"].map((name) =>
    tool({
      name,
      description: name,
      inputSchema: z.object({}),
      callback: () => "ok",
    }),
  );
  const catalog = () =>
    createSubagentRegistry(config, {
      pluginSubagents: registry.resolve().flatMap((plugin) => plugin.subagents),
      systemPrompt: "Parent context",
      knownTools: tools.map((entry) => entry.name),
    });
  const kinds = catalog();
  assert.equal(kinds.byId.get("research")?.name, "Research");
  assert.match(
    kinds.byId.get("other:research")!.instructions,
    /^Parent context\n\n---\n\nReview for Nova/,
  );
  const child = new Script();
  child.calls = 1;
  const [launch] = createSubagentTools({
    parent: "Nova",
    registry: kinds,
    tools,
    modelNames: [],
    createModel: () => child,
    resolveMetadata: async () => null,
    resolveModality: async () => null,
  });
  assert.ok(launch);
  assert.match(launch.description, /demo:research \(Findings Reviewer\)/);
  const agent = new Agent({ model: new Script(), printer: false });
  const result = await launch
    .stream({
      agent,
      toolUse: {
        toolUseId: "test",
        name: "launch_subagent",
        input: { kind: "demo:research", query: "Inspect the evidence." },
      },
      cancelSignal: agent.cancelSignal,
      invocationState: {},
      interrupt: () => assert.fail("unexpected interrupt"),
    })
    .next();
  assert.ok(result.done);
  assert.match(JSON.stringify(result.value), /done/);
  const prompt = JSON.stringify(child.lastOptions?.systemPrompt);
  assert.match(prompt, /Review for Nova. Keep {{llm.providerOptions}} literal/);
  assert.doesNotMatch(prompt, /Parent context/);
  assert.deepEqual(
    child.lastOptions?.toolSpecs?.map((spec) => spec.name),
    ["think", "retrieve_context"],
  );
  await registry.setEnabled("demo", false);
  assert.ok(!catalog().byId.has("demo:research"));
  await registry.uninstall("other");
  assert.ok(!catalog().byId.has("other:research"));
});

test("plugin OAuth reads credential templates only when the provider needs them", async (t) => {
  const { src, write } = setup(t);
  const get = t.mock.method(
    secrets,
    "get",
    async (_service: string, name: string) => Buffer.from("resolved-" + name),
  );
  const remote = { type: "streamable-http", url: "https://example.com/mcp" };
  const oauth = {
    clientId: "${secret:demo:id}",
    clientSecret: "${secret:demo:key}",
  };
  write("mcp", {
    mcpServers: {
      old: { ...remote, oauth: {} },
      secret: { ...remote, extensions: { [namespace]: { oauth } } },
      public: {
        ...remote,
        extensions: { [namespace]: { oauth: { clientId: "example-client" } } },
      },
    },
  });
  const plugin = loadPlugin(src);
  assert.equal(plugin.servers.length, 2);
  assert.equal(plugin.diagnostics.length, 1);
  const { name, transport } = plugin.servers[0]!;
  assert.equal(transport.type, "streamable-http");
  const provider = createMcpOAuthService().getProvider(name, transport);
  assert.equal(get.mock.callCount(), 0);
  assert.deepEqual(await provider.clientInformation(), {
    client_id: "resolved-id",
    client_secret: "resolved-key",
  });
  assert.deepEqual(transport.extensions?.[namespace]?.oauth, oauth);
});

test("plugin credentials cannot replace portable values or client-managed fields", (t) => {
  const { src, write } = setup(t);
  const ref = "${secret:demo:key}";
  const stdio = { type: "stdio", command: "node" };
  const remote = { type: "streamable-http", url: "https://example.com/mcp" };
  const ext = (settings: object) => ({ extensions: { [namespace]: settings } });
  write("mcp", {
    mcpServers: {
      reserved: { ...stdio, ...ext({ env: { PLUGIN_ROOT: ref } }) },
      wrong: { ...stdio, ...ext({ headers: { Token: ref } }) },
      duplicate: {
        ...remote,
        headers: { "X-Token": "portable" },
        ...ext({ headers: { "x-token": ref } }),
      },
      invalid: { ...remote, ...ext({ headers: { "bad key": ref } }) },
      managed: { ...remote, ...ext({ headers: { "Mcp-Session-Id": ref } }) },
      oauth: {
        ...remote,
        ...ext({ headers: { Authorization: ref }, oauth: { clientId: "a" } }),
      },
      valid: stdio,
    },
  });
  const plugin = loadPlugin(src);
  assert.deepEqual(
    plugin.servers.map((s) => s.name),
    ["demo-valid"],
  );
  assert.equal(plugin.diagnostics.length, 6);
});

test("missing plugin secrets fail before launch", async (t) => {
  const { src, dir, write } = setup(t);
  const get = t.mock.method(secrets, "get", async () => undefined);
  const marker = join(dir, "started");
  const ref = "${secret:demo:missing}";
  const stdio = {
    type: "stdio",
    command: "node",
    args: ["-e", "require('fs').writeFileSync(process.argv[1],'yes')", marker],
  };
  write("mcp", {
    mcpServers: {
      test: { ...stdio, extensions: { [namespace]: { env: { TOKEN: ref } } } },
    },
  });
  const plugin = loadPlugin(src);
  const manager = createMcpManager(
    new Config(join(dir, "mcp.json")),
    false,
    plugin.servers,
  );
  try {
    manager.reload();
    assert.equal(get.mock.callCount(), 0);
    manager.startDiscovery();
    await manager.waitForDiscovery(5000);
    assert.equal(manager.discoveryStates()[0]?.status, "failed");
    assert.equal(get.mock.callCount(), 1);
    assert.equal(existsSync(marker), false);
  } finally {
    await manager.disconnect();
  }
});

test("offline manifest, component and individual entry validation", (t) => {
  const { src, write, dir } = setup(t);
  write("plugin", { name: "demo", extra: "ignored" });
  write("mcp", {
    mcpServers: {
      bad: { command: "node" },
      external: { type: "streamable-http", url: "http://example.com" },
      shorthand: { type: "streamable-http", url: "http://127.1" },
      malformed: { type: "streamable-http", url: "https://@example.com" },
      invalidExtension: {
        type: "stdio",
        command: "node",
        extensions: { "example.org": 1 },
      },
      duplicate: {
        type: "streamable-http",
        url: "https://example.com",
        headers: { X: "1", x: "2" },
      },
      escape: { type: "stdio", command: "node", cwd: "./../" },
      ok: {
        type: "streamable-http",
        url: "https://example.com/mcp",
        headers: { X: "${PLUGIN_ROOT}" },
      },
    },
  });
  write("hooks", {
    hooks: {
      Missing: [{}],
      Stop: [
        { command: "echo wrong" },
        { command: "node", extensions: { "org.example": null } },
        { command: "node", extensions: { "org.example": { arbitrary: 42 } } },
      ],
    },
  });
  const plugin = loadPlugin(src);
  assert.equal(plugin.manifest.name, "demo");
  assert.equal(plugin.servers.length, 1);
  const remote = plugin.servers[0]!.transport;
  assert.equal(remote.type, "streamable-http");
  assert.equal(remote.headers?.X, "${PLUGIN_ROOT}");
  assert.equal(plugin.handlers.length, 1);
  assert.equal(plugin.diagnostics.length, 11);
  assert.deepEqual(
    plugin.skills.map((s) => s.name),
    ["demo-brief"],
  );
  write("mcp", { $schema: schema("plugin"), mcpServers: {} });
  assert.equal(loadPlugin(src).servers.length, 0);
  write("plugin", { name: "demo", extensions: { vendor: false } });
  assert.throws(() => loadPlugin(src), /plugin.json/);
  write("plugin", { name: "demo", $schema: "https://example.com/unknown" });
  assert.throws(() => loadPlugin(src), /plugin.json/);
  write("plugin", { name: "demo" });
  const outside = join(dir, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(src, "skills", "escape"), "junction");
  assert.ok(loadPlugin(src).diagnostics.some((d) => d.includes("escapes")));
});

test("two installations have independent ownership, activation and rollback", async (t) => {
  const { src, write, dir, home, registry } = setup(t);
  const one = await registry.install(src);
  assert.ok(one.entry.enabled);
  assert.ok(!existsSync(join(home, "skills")));
  await assert.rejects(registry.install(src), /already installed/);
  write("plugin", { name: "other" });
  await registry.install(src, { project: true });
  assert.deepEqual(
    registry.resolve().map((p) => p.manifest.name),
    ["demo", "other"],
  );
  assert.equal(new PluginRegistry(src).list().length, 1);
  await assert.rejects(registry.update("demo"), /changed plugin name/);
  assert.equal(registry.get("demo").snapshot, one.entry.snapshot);
  const skills = createAgentSkillsPlugin(
    registry.resolve().flatMap((p) => p.skills),
  );
  const agent = new Agent({
    model: new Script(),
    plugins: [skills],
    printer: false,
  });
  await agent.initialize();
  assert.ok(
    (await skills.getAvailableSkills(agent)).some(
      (s) => s.name === "demo-brief",
    ),
  );
  await registry.setEnabled("demo", false);
  assert.equal(registry.resolve().length, 1);
  await registry.uninstall("other", true);
  assert.equal(registry.resolve().length, 0);
  await registry.setEnabled("demo", true);
  assert.equal(registry.resolve().length, 1);
  writeFileSync(join(one.plugin.skills[0]!.path!, "SKILL.md"), "changed");
  assert.throws(() => registry.inspect(one.entry), /changed on disk/);
  assert.ok(existsSync(dir));
});

test("a disabled project installation shadows the global revision", async (t) => {
  const { registry, src, write } = setup(t);
  await registry.install(src);
  write("plugin", { name: "demo", version: "2" });
  await registry.install(src, { project: true });
  assert.deepEqual(
    registry.resolve().map((p) => p.manifest.version),
    ["2"],
  );
  await registry.setEnabled("demo", false, true);
  assert.deepEqual(registry.resolve(), []);
  await registry.uninstall("demo", true);
  assert.deepEqual(
    registry.resolve().map((p) => p.manifest.version),
    ["1"],
  );
});

test("stdio discovery, immutable revisions and persistent data", async (t) => {
  const { src, write, dir, registry } = setup(t);
  const get = t.mock.method(secrets, "get", async () =>
    Buffer.from("fixture-token"),
  );
  const record = [{ command: "node", args: ["record.cjs"] }];
  write("hooks", { hooks: { PreToolUse: record, PostToolUse: record } });
  writeFileSync(
    join(src, "record.cjs"),
    `
    const fs = require("node:fs");
    fs.appendFileSync(require("node:path").join(process.env.PLUGIN_DATA,"events"), fs.readFileSync(0,"utf8")+"\\n");
  `,
  );
  write("mcp", {
    mcpServers: {
      sample: {
        type: "stdio",
        command: "node",
        args: ["${PLUGIN_ROOT}/server.cjs"],
        env: {
          DEMO: "${PLUGIN_DATA}",
          OTHER: "${UNKNOWN}",
          LITERAL: "${secret:demo:literal}",
        },
        extensions: {
          [namespace]: { env: { TOKEN: "Bearer ${secret:demo:key}" } },
        },
      },
    },
  });
  writeFileSync(
    join(src, "server.cjs"),
    `
    const {PLUGIN_DATA,PLUGIN_ROOT,DEMO,OTHER,TOKEN,LITERAL}=process.env;
    if(TOKEN!=="Bearer fixture-token" || LITERAL!=="\${secret:demo:literal}")process.exit(1);
    if(DEMO!==PLUGIN_DATA || OTHER!=='\${UNKNOWN}' || process.cwd()!==PLUGIN_ROOT)process.exit(1);
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {id,method,params}=JSON.parse(line);
      if(id===undefined)return;
      const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'demo',version:'1'}}:
        method==='tools/call'?{content:[{type:'text',text:'sample output'}]}:
        {tools:[{name:'sample',inputSchema:{type:'object',properties:{}}}]};
      console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
    });`,
  );
  const { entry, plugin: staged } = await registry.install(src);
  assert.equal(entry.enabled, false);
  const preview = registry.inspect(entry).handlers[0]!.env.PLUGIN_DATA!;
  assert.equal(staged.handlers[0]!.env.PLUGIN_DATA, preview);
  assert.ok(!existsSync(preview));
  assert.deepEqual(registry.resolve(), []);
  await registry.setEnabled("demo", true);
  const [server] = pluginServers(registry.resolve(), []);
  assert.equal(server?.transport.type, "stdio");
  const data = server!.transport.env!.PLUGIN_DATA!;
  assert.equal(data, preview);
  writeFileSync(join(data, "note"), "persist");
  const manager = createMcpManager(new Config(join(dir, "mcp.json")), false, [
    server!,
  ]);
  try {
    assert.equal(get.mock.callCount(), 0);
    manager.startDiscovery();
    await manager.waitForDiscovery(8000);
    assert.equal(manager.discoveredTools()[0]?.wireName, "sample");
    assert.equal(get.mock.callCount(), 1);
    assert.doesNotMatch(JSON.stringify(manager.listServers()), /fixture-token/);
    assert.doesNotMatch(
      readFileSync(join(src, "mcp.json"), "utf8"),
      /fixture-token/,
    );
    const hooks = new CommandHooks(
      registry.resolve()[0]!.handlers,
      dir,
      () => "root",
      [],
    );
    const tools = manager.discoveredTools();
    const agent = new Agent({
      model: new Script(tools[0]!.name),
      printer: false,
      tools,
      plugins: [hooks],
      interventions: [hooks],
    });
    await agent.invoke("call sample");
    const [before, after] = readEvents(data);
    const profile = { name: "mcp", input: { name: "sample", arguments: {} } };
    assert.deepEqual(before.tool_profile, profile);
    assert.deepEqual(after.tool_profile, {
      ...profile,
      result: {
        content: [{ type: "text", text: "sample output" }],
        isError: false,
      },
    });
  } finally {
    await manager.disconnect();
  }
  write("plugin", { name: "demo", version: "2" });
  assert.equal((await registry.update("demo")).entry.enabled, false);
  await registry.setEnabled("demo", true);
  const next = registry.resolve()[0]!.servers[0]!.transport;
  assert.equal(next.type, "stdio");
  assert.equal(
    readFileSync(join(next.env!.PLUGIN_DATA!, "note"), "utf8"),
    "persist",
  );
});

test("HTTP discovery preserves literal plugin headers and protects managed headers", async (t) => {
  const { src, write, dir } = setup(t);
  const requests: IncomingHttpHeaders[] = [];
  const portable: IncomingHttpHeaders[] = [];
  const get = t.mock.method(
    secrets,
    "get",
    async (_service: string, name: string) => Buffer.from("fixture-" + name),
  );
  const server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    (req.url === "/portable" ? portable : requests).push(req.headers);
    let body = "";
    for await (const chunk of req) body += chunk;
    const { id, method, params } = JSON.parse(body);
    if (id === undefined) {
      res.writeHead(202).end();
      return;
    }
    const result =
      method === "initialize"
        ? {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "local", version: "1" },
          }
        : {
            tools: [
              {
                name: "local",
                inputSchema: { type: "object", properties: {} },
              },
            ],
          };
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Mcp-Session-Id": "managed",
    });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  write("mcp", {
    mcpServers: {
      portable: {
        type: "streamable-http",
        url: `http://127.0.0.1:${address.port}/portable`,
        headers: {
          Authorization: "untrusted",
          "X-Token": "${secret:demo:literal}",
        },
      },
      test: {
        type: "streamable-http",
        url: `http://127.0.0.1:${address.port}/mcp`,
        headers: {
          "X-Literal": "${PLUGIN_ROOT}",
          "Mcp-Session-Id": "untrusted",
          "X-Portable": "${secret:demo:literal}",
        },
        extensions: {
          [namespace]: {
            headers: {
              Authorization: "Bearer ${secret:demo:token}",
              "X-Secret": "${secret:demo:key}",
            },
          },
        },
      },
    },
  });
  const manager = createMcpManager(
    new Config(join(dir, "mcp.json")),
    false,
    loadPlugin(src).servers,
  );
  try {
    assert.equal(
      (await manager.listAuthStatuses()).find((row) => row.name === "demo-test")
        ?.status,
      "unsupported",
    );
    assert.equal(get.mock.callCount(), 0);
    manager.startDiscovery();
    await manager.waitForDiscovery(8000);
    assert.equal(manager.discoveredTools()[0]?.wireName, "local");
    assert.equal(get.mock.callCount(), 2);
    assert.doesNotMatch(JSON.stringify(manager.listServers()), /fixture-/);
    assert.ok(portable.length && requests.length);
    for (const headers of portable) {
      assert.equal(headers.authorization, undefined);
      assert.equal(headers["x-token"], "${secret:demo:literal}");
    }
    assert.equal(requests[0]?.["mcp-session-id"], undefined);
    assert.equal(requests.at(-1)?.["mcp-session-id"], "managed");
    for (const headers of requests) {
      assert.equal(headers["x-literal"], "${PLUGIN_ROOT}");
      assert.equal(headers["x-portable"], "${secret:demo:literal}");
      assert.equal(headers["x-secret"], "fixture-key");
      assert.equal(headers.authorization, "Bearer fixture-token");
    }
  } finally {
    await manager.disconnect();
  }
});

class Script extends Model {
  lastOptions?: StreamOptions;
  constructor(private readonly toolName = "example") {
    super();
  }
  calls = 0;
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(
    _messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    this.lastOptions = options;
    const first = ++this.calls === 1;
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (first) {
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: this.toolName, toolUseId: "call" },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "toolUseInputDelta", input: "{}" },
      };
    } else {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "done" },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield {
      type: "modelMessageStopEvent",
      stopReason: first ? "toolUse" : "endTurn",
    };
  }
}

test("steering decisions apply to individual submissions before batching", async (t) => {
  const { src, write, dir, registry } = setup(t);
  write("hooks", {
    hooks: { UserPromptSubmit: [{ command: "node", args: ["submit.cjs"] }] },
  });
  writeFileSync(
    join(src, "submit.cjs"),
    `
    const {prompt}=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
    console.log(JSON.stringify(prompt==="blocked"
      ? {decision:"deny", reason:"declined"}
      : {additional_context:"accepted "+prompt}));
  `,
  );
  await registry.install(src, { trust: true });
  const runtime = new CommandHooks(
    registry.resolve()[0]!.handlers,
    dir,
    () => "id",
    [],
  );
  const controller = new ChatTurnSteeringController();
  controller.queue([
    { text: "blocked", attachments: [] },
    { text: "keep", attachments: [] },
  ]);
  const model = new Script();
  model.calls = 1;
  const warn = t.mock.method(console, "warn", () => {});
  const agent = new Agent({
    model,
    printer: false,
    plugins: [runtime],
    interventions: [runtime, createChatTurnSteeringIntervention(controller)],
  });
  await agent.invoke("initial");
  const history = JSON.stringify(agent.messages);
  assert.match(history, /accepted initial/);
  assert.match(history, /accepted keep/);
  assert.doesNotMatch(history, /blocked/);
  assert.ok(
    warn.mock.calls.some(({ arguments: args }) =>
      args.join(" ").includes("declined"),
    ),
  );
});

test("delegation runs only tool hooks and an allow cannot bypass a later guard", async (t) => {
  const { src, write, dir, registry } = setup(t);
  const record = { command: "node", args: ["log.cjs"] };
  const hooks = Object.fromEntries(hookEvents.map((name) => [name, [record]]));
  hooks.PreToolUse!.push({
    command: "node",
    args: ["-e", "console.log('invalid')"],
  });
  write("hooks", { hooks });
  writeFileSync(
    join(src, "log.cjs"),
    `
    const fs = require("node:fs");
    const event = JSON.parse(fs.readFileSync(0,"utf8"));
    fs.appendFileSync(require("node:path").join(process.env.PLUGIN_DATA,"events"),JSON.stringify(event)+"\\n");
    if (event.hook_event_name==="PreToolUse") console.log('{"decision":"allow"}');
  `,
  );
  await registry.install(src, { trust: true });
  const { handlers } = registry.resolve()[0]!;
  const warnings: string[] = [];
  const runtime = new CommandHooks(
    handlers,
    dir,
    () => "id",
    [],
    (message) => warnings.push(message),
  );
  const root = new Agent({
    model: new Script(),
    plugins: [runtime],
    interventions: [runtime],
    printer: false,
  });
  await root.initialize();
  const guard = new (class extends InterventionHandler {
    readonly name = "mandatory";
    override beforeToolCall(): ReturnType<typeof InterventionActions.deny> {
      return InterventionActions.deny("mandatory guard");
    }
  })();
  let calls = 0;
  const tools = [
    tool({
      name: "example",
      description: "example",
      inputSchema: z.object({}),
      callback: () => {
        calls++;
        return "ok";
      },
    }),
  ];
  for (const guarded of [true, false]) {
    const child = new Agent({
      model: new Script(),
      tools,
      printer: false,
      interventions: [hooksFor(root)!, ...(guarded ? [guard] : [])],
    });
    await child.invoke("internal delegation");
    assert.equal(calls, guarded ? 0 : 1);
    if (guarded)
      assert.match(JSON.stringify(child.messages), /mandatory guard/);
  }
  assert.equal(warnings.length, 2);
  assert.deepEqual(
    readEvents(handlers[0]!.env.PLUGIN_DATA!).map(
      (event) => event.hook_event_name,
    ),
    ["PreToolUse", "PreToolUse", "PostToolUse"],
  );
});

for (const decision of ["allow", "deny"]) {
  test("portable hook execution and " + decision, async (t) => {
    const { src, dir, write, registry } = setup(t);
    const handler = {
      command: "node",
      args: ["${PLUGIN_ROOT}/hook.cjs", "${PLUGIN_DATA}"],
    };
    const hooks = Object.fromEntries(
      hookEvents.map((event) => [event, [handler]]),
    );
    hooks.PreToolUse!.push({ ...handler, args: [...handler.args, decision] });
    write("hooks", { hooks });
    writeFileSync(
      join(src, "hook.cjs"),
      `
    const fs=require("node:fs"),path=require("node:path");
    const body=JSON.parse(fs.readFileSync(0,"utf8"));
    if(process.cwd()!==process.env.PLUGIN_ROOT||process.argv[2]!==process.env.PLUGIN_DATA)process.exit(1);
    fs.appendFileSync(path.join(process.argv[2],"events"),JSON.stringify(body)+"\\n");
    function send(value){console.log(JSON.stringify(value))}
    switch(body.hook_event_name){
      case "UserPromptSubmit": if(body.prompt==="blocked")send({decision:"deny",reason:"no prompts"});else send({additional_context:"submit context"});break;
      case "SessionStart":send({additional_context:"start context"});break;
      case "PreToolUse": send(process.argv[3]==="deny"?{decision:"deny",reason:"no tools"}:{decision:"allow"});break;
      case "PostToolUse":send({additional_context:"result context"});break;
      case "Stop":if(!body.continuation_active)send({decision:"continue",reason:"continue please"});break;
    }`,
    );
    await registry.install(src, { trust: true });
    const plugin = registry.resolve()[0]!;
    let ran = 0,
      asked = 0;
    const model = new Script();
    const tools = [
      tool({
        name: "example",
        description: "example",
        inputSchema: z.object({}),
        callback: () => {
          ran++;
          return "ok";
        },
      }),
    ];
    const runtime = new CommandHooks(plugin.handlers, dir, () => "id", tools);
    const agent = new Agent({
      model,
      tools,
      plugins: [runtime],
      printer: false,
      interventions: [
        runtime,
        new HoomanToolApprovalIntervention({
          ask: async () => {
            asked++;
            return "reject";
          },
        }),
      ],
    });
    await agent.invoke("hello");
    assert.equal(asked, 0);
    assert.equal(ran, decision === "allow" ? 1 : 0);
    const events = readEvents(plugin.handlers[0]!.env.PLUGIN_DATA!);
    const names = events.map((e) => e.hook_event_name);
    assert.equal(names.filter((n) => n === "SessionStart").length, 1);
    assert.equal(names.filter((n) => n === "UserPromptSubmit").length, 1);
    assert.equal(names.filter((n) => n === "PreToolUse").length, 2);
    assert.equal(names.filter((n) => n === "PostToolUse").length, ran);
    assert.deepEqual(
      events
        .filter((e) => e.hook_event_name === "Stop")
        .map((e) => e.continuation_active),
      [false, true],
    );
    assert.ok(events.every((e) => e.cwd === dir && e.session_id === "id"));
    const messages = JSON.stringify(agent.messages);
    for (const text of [
      "start context",
      "submit context",
      "continue please",
      ran ? "result context" : "no tools",
    ])
      assert.ok(messages.includes(text), text);
    await assert.rejects(agent.invoke("blocked"), /no prompts/);
    assert.ok(!JSON.stringify(agent.messages).includes("blocked"));
  });
}
