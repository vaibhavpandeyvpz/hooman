import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, after, before } from "node:test";
import { create, exec, defineTool, z } from "hoomanjs/sdk";

const previousHome = process.env.HOOMAN_HOME;
const cwd = await mkdtemp(join(tmpdir(), "hooman-sdk-"));
const file = join(cwd, "config.json");
const requests = [];
const pending = Promise.withResolvers();
const disconnected = Promise.withResolvers();
let judgments = 0;
let failGoal = false;
const server = createServer(async (req, res) => {
  if (req.url !== "/api/chat") return res.writeHead(404).end();
  let data = "";
  for await (const chunk of req) data += chunk;
  const body = JSON.parse(data);
  const { messages, model } = body;
  requests.push(body);
  if (messages.some((m) => m.content === "delayed request")) {
    pending.resolve();
    res.once("close", () => disconnected.resolve());
    return;
  }
  const useTool =
    messages.findLastIndex((m) => m.role === "user" && m.content === "lookup") >
    messages.findLastIndex((m) => m.role === "tool");
  const shell =
    messages.some((m) => m.content === "check shell") &&
    !messages.some((m) => m.role === "tool");
  const judge =
    body.tools?.length === 1 &&
    body.tools[0].function.name === "strands_structured_output";
  let call;
  if (judge) {
    judgments++;
    call = {
      name: "strands_structured_output",
      arguments:
        failGoal || judgments === 1
          ? { passed: false, feedback: "Give a short answer." }
          : { passed: true },
    };
  } else if (useTool) {
    call = { name: "lookup_ticket", arguments: { ticket: 42 } };
  } else if (shell) {
    call = { name: "shell", arguments: { command: "echo sdk-test" } };
  }
  const parts = call
    ? [{ content: "", tool_calls: [{ function: call }] }]
    : [{ content: "local " }, { content: "answer" }];
  res.setHeader("content-type", "application/x-ndjson");
  for (const part of parts) {
    res.write(
      JSON.stringify({
        model,
        message: { role: "assistant", ...part },
        done: false,
      }) + "\n",
    );
  }
  res.end(
    JSON.stringify({
      model,
      message: { role: "assistant", content: "" },
      done: true,
      done_reason: "stop",
      eval_count: 2,
      prompt_eval_count: 3,
    }) + "\n",
  );
});

before(async () => {
  process.env.HOOMAN_HOME = cwd;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseURL = "http://127.0.0.1:" + server.address().port;
  await writeFile(
    file,
    JSON.stringify({
      name: "Hooman",
      providers: [{ name: "local", provider: "ollama", options: { baseURL } }],
      llms: ["default", "custom"].map((name) => ({
        name,
        provider: "local",
        options: { model: name },
        metadata: { name, context: 8192 },
      })),
      // This fixture scripts the conversation and goal judge, not a graph extractor.
      knowledge: false,
      search: { enabled: false },
    }),
  );
});
after(async () => {
  server.closeAllConnections();
  server.close();
  if (previousHome === undefined) delete process.env.HOOMAN_HOME;
  else process.env.HOOMAN_HOME = previousHome;
  await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
});

test("one-shot run uses session overrides without changing the profile", async () => {
  const saved = await readFile(file, "utf8");
  const result = await exec("start", {
    cwd,
    model: "custom",
    effort: "medium",
    mode: "ask",
    instructions: "Prefer small patches.",
  });
  assert.equal(result.text, "local answer");
  assert.equal(result.stopReason, "endTurn");
  assert.equal(result.usage.totalTokens, 5);
  const call = requests.find((body) =>
    body.messages.some((m) => m.content === "start"),
  );
  assert.equal(call.model, "custom");
  assert.equal(call.think, "medium");
  assert.match(call.messages[0].content, /Prefer small patches/);
  assert.equal(await readFile(file, "utf8"), saved);
});

test("stream deltas, follow up, close twice and resume persisted messages", async () => {
  const session = await create({
    cwd,
    instructions: "Session instruction.",
  });
  const events = await Array.fromAsync(session.stream("first"));
  assert.deepEqual(
    events.map((event) => event.type),
    ["text", "text", "done"],
  );
  assert.equal(events.at(-1).result.sessionId, session.sessionId);
  assert.equal(
    events.at(-1).result.text,
    events
      .slice(0, 2)
      .map((e) => e.text)
      .join(""),
  );
  await session.run("second");
  const second = requests.find((body) =>
    body.messages.some((m) => m.content === "second"),
  );
  assert.match(second.messages[0].content, /Session instruction/);
  assert.ok(second.messages.some((m) => m.content === "first"));
  await Promise.all([session.close(), session.close()]);
  await assert.rejects(session.run("third"), /closed/);
  const resumed = await exec("resume", {
    cwd,
    sessionId: session.sessionId,
  });
  assert.equal(resumed.sessionId, session.sessionId);
  const history = requests.find((body) =>
    body.messages.some((m) => m.content === "resume"),
  );
  assert.ok(history.messages.some((m) => m.content === "second"));
});

function lookup(callback) {
  return defineTool({
    name: "lookup_ticket",
    description: "Look up a ticket",
    inputSchema: z.object({ ticket: z.number() }),
    execute: callback,
  });
}

test("custom tools use explicit approval and report the tool lifecycle", async () => {
  const calls = [];
  const approvals = [];
  const session = await create({
    cwd,
    tools: [
      lookup(async ({ ticket }) => {
        calls.push(ticket);
        return "ticket found";
      }),
    ],
    approve: (request) => {
      approvals.push(request.toolName);
      return request.toolName === "lookup_ticket";
    },
  });
  try {
    const events = await Array.fromAsync(session.stream("lookup"));
    assert.deepEqual(approvals, ["lookup_ticket"]);
    assert.deepEqual(calls, [42]);
    const start = events.find((e) => e.type === "tool-start");
    const end = events.find((e) => e.type === "tool-end");
    assert.equal(start.id, end.id);
    assert.equal(start.name, "lookup_ticket");
    assert.deepEqual(start.input, { ticket: 42 });
    assert.ok(end.success);
    assert.equal(events.at(-1).result.text, "local answer");
  } finally {
    await session.close();
  }
});

test("unanswered requests are denied and never execute a custom tool", async () => {
  let count = 0;
  await exec("lookup", {
    cwd,
    tools: [
      lookup(async () => {
        count++;
        return "unexpected";
      }),
    ],
  });
  assert.equal(count, 0);
});

test("a busy session rejects overlapping calls and recovers from an early break", async () => {
  const session = await create({ cwd });
  try {
    for await (const event of session.stream("hello")) {
      assert.equal(event.type, "text");
      await assert.rejects(session.run("overlap"), /already running/);
      break;
    }
    assert.equal((await session.run("after break")).text, "local answer");
    await assert.rejects(session.run("   "), /non-empty/);
    await assert.rejects(
      session.run("cancel", { signal: AbortSignal.abort() }),
      { name: "AbortError" },
    );
  } finally {
    await session.close();
  }
});

test("bad session inputs, duplicate tools and unknown models fail clearly", async () => {
  await assert.rejects(
    create({ cwd, sessionId: "../outside" }),
    /Invalid session/,
  );
  await assert.rejects(create({ cwd, mode: "mistake" }), /Unknown Hooman mode/);
  await assert.rejects(
    create({ cwd, model: "missing" }),
    /Unknown configured model/,
  );
  await assert.rejects(
    create({ cwd, effort: "infinite" }),
    /Unknown reasoning/,
  );
  const entry = lookup(async () => "");
  await assert.rejects(
    create({ cwd, tools: [entry, entry] }),
    /Duplicate tool/,
  );
});

test("project scopes stay isolated across concurrent tool calls", async () => {
  const { getCwd, create: rootFactory, createAgent } = await import("hoomanjs");
  assert.equal(create, rootFactory);
  assert.equal(typeof createAgent, "function");
  const original = process.cwd();
  const projects = [join(cwd, "alpha"), join(cwd, "beta")];
  const seen = await Promise.all(
    projects.map(async (project) => {
      await mkdir(project);
      let actual;
      await exec("lookup", {
        cwd: project,
        tools: [
          lookup(async (_, context) => {
            assert.equal(context.cwd, project);
            assert.ok(context.sessionId);
            assert.ok(context.signal instanceof AbortSignal);
            actual = getCwd();
            return "ok";
          }),
        ],
        approve: () => true,
      });
      return actual;
    }),
  );
  assert.deepEqual(seen, projects);
  assert.equal(process.cwd(), original);
});

test("SDK cwd selects project instructions, design and configuration across turns", async () => {
  const project = join(cwd, "sdk-project");
  await mkdir(join(project, ".hooman"), { recursive: true });
  await writeFile(join(project, "AGENTS.md"), "PROJECT_INSTRUCTIONS_1");
  await writeFile(join(project, "DESIGN.md"), "PROJECT_DESIGN");
  await writeFile(
    join(project, ".hooman", "config.json"),
    JSON.stringify({ name: "ProjectAssistant" }),
  );
  const agent = await create({ cwd: project });
  try {
    for (const turn of [1, 2]) {
      if (turn === 2)
        await writeFile(join(project, "AGENTS.md"), "PROJECT_INSTRUCTIONS_2");
      const prompt = "Read project instructions " + turn;
      await agent.run(prompt);
      const call = requests.find((body) =>
        body.messages.some((m) => m.content === prompt),
      );
      const system = call.messages.find((m) => m.role === "system").content;
      assert.ok(system.includes("PROJECT_INSTRUCTIONS_" + turn));
      assert.ok(system.includes("PROJECT_DESIGN"));
      assert.ok(system.includes("ProjectAssistant"));
      assert.ok(system.includes("sdk-project"));
    }
  } finally {
    await agent.close();
  }
});

test("session overrides can define a model in memory", async () => {
  const { LlmProvider } = await import("hoomanjs/sdk");
  const saved = await readFile(file, "utf8");
  await exec("custom provider", {
    cwd,
    config: {
      providers: [
        {
          name: "other",
          provider: LlmProvider.Ollama,
          options: { baseURL: "http://127.0.0.1:" + server.address().port },
        },
      ],
      llms: [
        {
          name: "private",
          provider: "other",
          options: { model: "local-llm" },
          metadata: { name: "local-llm", context: 8192 },
        },
      ],
    },
  });
  const call = requests.find((body) =>
    body.messages.some((m) => m.content === "custom provider"),
  );
  assert.equal(call.model, "local-llm");
  assert.equal(await readFile(file, "utf8"), saved);
});

test("closing an unfinished stream releases the session", async () => {
  const session = await create({ cwd });
  const stream = session.stream("paused")[Symbol.asyncIterator]();
  assert.equal((await stream.next()).value.type, "text");
  await session.close();
  assert.ok((await stream.next()).done);
  await assert.rejects(session.run("again"), /closed/);
});

test(
  "abort stops an in-flight request and closes the connection",
  { timeout: 20000 },
  async () => {
    const session = await create({ cwd });
    const controller = new AbortController();
    const turn = session.run("delayed request", { signal: controller.signal });
    await pending.promise;
    controller.abort();
    await assert.rejects(turn, { name: "AbortError" });
    await disconnected.promise;
    await session.close();
  },
);

const cli = fileURLToPath(
  new URL("./dist/cli.js", import.meta.resolve("hoomanjs/package.json")),
);
function execCli(...args) {
  return promisify(execFile)(process.execPath, [cli, "exec", ...args], {
    cwd,
    windowsHide: true,
    timeout: 55000,
  });
}

test("compiled exec uses the SDK profile, model, mode, effort and resumable sessions", async () => {
  const { stdout } = await execCli(
    "--mode",
    "ask",
    "--model",
    "custom",
    "--effort",
    "medium",
    "--session",
    "cli-test",
    "from exec",
  );
  assert.equal(stdout.trim(), "local answer");
  const call = requests.find((body) =>
    body.messages.some((m) => m.content === "from exec"),
  );
  assert.equal(call.think, "medium");
  assert.equal(call.model, "custom");
  assert.ok(!call.tools.some((t) => t.function.name === "shell"));
  const result = await exec("from SDK", { cwd, sessionId: "cli-test" });
  assert.equal(result.text, stdout.trim());
  const resumed = requests.find((body) =>
    body.messages.some((m) => m.content === "from SDK"),
  );
  assert.ok(resumed.messages.some((m) => m.content === "from exec"));
});

test("exec denies approval requests without a terminal", async () => {
  await execCli("check shell");
  assert.ok(
    requests.some((body) =>
      body.messages.some(
        (m) =>
          m.role === "tool" && m.content.includes("no interactive terminal"),
      ),
    ),
  );
});

test("exec goal retries and prints only the final answer to stdout", async () => {
  judgments = 0;
  const { stdout, stderr } = await execCli("--goal", "Answer in two words.");
  assert.equal(stdout.trim(), "local answer");
  assert.equal(judgments, 2);
  assert.match(stderr, /Goal unmet. Retrying/);
  assert.match(stderr, /Goal met after 2 attempts/);
});

test("exec reports an unmet goal through its exit code", async () => {
  failGoal = true;
  try {
    await assert.rejects(execCli("--goal", "Test unmet goal"), (error) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout.trim(), "local answer");
      assert.match(error.stderr, /Goal unmet \(5 attempts\)/);
      return true;
    });
  } finally {
    failGoal = false;
  }
});

test("exec --yolo enables a shell call for this invocation", async () => {
  const start = requests.length;
  await execCli("--yolo", "check shell");
  assert.ok(
    requests
      .slice(start)
      .some((body) =>
        body.messages.some(
          (m) => m.role === "tool" && m.content.includes("sdk-test"),
        ),
      ),
  );
});

test("yolo is opt-in for each session, even when resuming a saved turn", async () => {
  let approved = 0;
  let prompted = 0;
  const tools = [
    lookup(() => {
      approved++;
      return "found";
    }),
  ];
  const approve = () => {
    prompted++;
    return false;
  };
  const { sessionId } = await exec("lookup", {
    cwd,
    tools,
    approve,
    yolo: true,
  });
  assert.equal(approved, 1);
  assert.equal(prompted, 0);
  await exec("lookup", { cwd, tools, approve, sessionId });
  assert.equal(approved, 1);
  assert.equal(prompted, 1);
});

test("session skills, plugin and MCP server reach the first model call without persisting", async () => {
  const dir = join(cwd, "extensions");
  const plugin = join(dir, "demo");
  await mkdir(join(plugin, "skills", "brief"), { recursive: true });
  await writeFile(
    join(plugin, "plugin.json"),
    JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
      name: "demo",
      version: "1",
    }),
  );
  await writeFile(
    join(plugin, "skills", "brief", "SKILL.md"),
    "---\nname: brief\ndescription: Write a summary.\n---\nSummarize.",
  );
  await mkdir(join(dir, "checklist"));
  await writeFile(
    join(dir, "checklist", "SKILL.md"),
    "---\nname: checklist\ndescription: Check all tests.\n---\nList the tests.",
  );
  await writeFile(
    join(dir, "server.mjs"),
    `
    import { createInterface } from "node:readline";
    for await (const line of createInterface({input:process.stdin})) {
      const {id,method,params} = JSON.parse(line);
      if (id === undefined) continue;
      const result=method==="initialize" ? {
        protocolVersion:params.protocolVersion, capabilities:{tools:{}},
        serverInfo:{name:"catalog",version:"1.0.0"}, instructions:"SDK catalog connected."
      } : {tools:[]};
      console.log(JSON.stringify({jsonrpc:"2.0",id,result}));
    }
  `,
  );
  await exec("with extensions", {
    cwd: dir,
    mcpServers: {
      catalog: {
        type: "stdio",
        command: process.execPath,
        args: ["server.mjs"],
      },
    },
    plugins: ["./demo"],
    skills: [
      "./checklist",
      {
        name: "inline-review",
        description: "Review an issue.",
        instructions: "List the risks.",
      },
    ],
  });
  await exec("without extensions", { cwd: dir });
  const payload = (prompt) =>
    JSON.stringify(
      requests.find((body) => body.messages.some((m) => m.content === prompt)),
    );
  for (const name of [
    "SDK catalog connected.",
    "demo-brief",
    "checklist",
    "inline-review",
  ]) {
    assert.ok(payload("with extensions").includes(name), "Missing " + name);
    assert.ok(!payload("without extensions").includes(name), "Leaked " + name);
  }
});

test("invalid session extensions fail before invoking a model", async () => {
  const count = requests.length;
  await assert.rejects(
    create({ cwd, mcpServers: { bad: { type: "invalid" } } }),
    /Invalid MCP server/,
  );
  await assert.rejects(create({ cwd, plugins: ["."] }), /plugin.json/);
  await assert.rejects(
    create({ cwd, skills: [{ name: "bad" }] }),
    /inline skill/,
  );
  assert.equal(requests.length, count);
});
