import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { HoomanAcpAgent } from "../src/acp/acp-agent.js";

async function profile(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "hooman-acp-auth-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { cwd: dir, home: join(dir, "home") };
}

test("ACP negotiates terminal setup independently of shell access", async (t) => {
  const { cwd, home } = await profile(t);
  const original = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(() => {
    if (original === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = original;
  });
  const agent = new HoomanAcpAgent({ name: "test", version: "0" });
  const { authMethods } = agent.initialize({
    protocolVersion: 1,
    clientCapabilities: { auth: { terminal: true } },
  });
  assert.equal(authMethods?.length, 1);
  const method = authMethods?.[0];
  assert.ok(method && "type" in method);
  assert.equal(method.type, "terminal");
  assert.equal(method.id, "hooman-setup");
  assert.deepEqual(method.args, ["--setup"]);
  assert.deepEqual(method.env, {});
  await assert.rejects(agent.newSession({ cwd, mcpServers: [] }), {
    code: -32000,
  });
  assert.deepEqual((await agent.listSessions({})).sessions, []);
  assert.equal(existsSync(join(home, "config.json")), false);
  for (const clientCapabilities of [
    undefined,
    { terminal: true, _meta: { "terminal-auth": true } },
    { terminal: true, auth: { terminal: false } },
  ]) {
    assert.deepEqual(
      agent.initialize({ protocolVersion: 1, clientCapabilities }).authMethods,
      [],
    );
  }
});

// Give Ink a terminal over pipes so the real CLI and wizard run on CI too.
const tty = `Object.assign(process.stdin, { isTTY: true, setRawMode() {} });
Object.assign(process.stdout, { isTTY: true, columns: 100, rows: 24 });`;

for (const cancel of [true, false]) {
  test(`acp --setup ${cancel ? "cancels without saving" : "saves a local provider and exits"}`, async (t) => {
    const { cwd, home } = await profile(t);
    const child = spawn(
      process.execPath,
      [
        "--import",
        import.meta.resolve("tsx"),
        "--import",
        `data:text/javascript,${encodeURIComponent(tty)}`,
        fileURLToPath(new URL("../src/cli.ts", import.meta.url)),
        "acp",
        ...(cancel ? ["--quiet"] : []),
        "--setup",
      ],
      {
        cwd,
        env: {
          ...process.env,
          HOOMAN_HOME: home,
          TSX_TSCONFIG_PATH: fileURLToPath(
            new URL("../tsconfig.json", import.meta.url),
          ),
          CI: "false",
        },
        timeout: 30000,
        windowsHide: true,
      },
    );
    let output = "";
    const prompts = ["Inference provider", "Web search (optional)"];
    child.stderr.on("data", (chunk) => (output += chunk));
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (prompts[0] && output.includes(prompts[0])) {
        prompts.shift();
        child.stdin.write(cancel ? "\x03" : "\r");
      }
    });
    const [code] = await once(child, "close");
    assert.equal(code, cancel ? 1 : 0, output);
    assert.equal(prompts.length, cancel ? 1 : 0, output);
    const config = join(home, "config.json");
    if (cancel) assert.equal(existsSync(config), false);
    else {
      const saved = JSON.parse(await readFile(config, "utf8"));
      assert.equal(saved.providers[0].provider, "llama-cpp");
      assert.equal(saved.search.enabled, false);
    }
  });
}
