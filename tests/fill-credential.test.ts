import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter } from "node:path";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  Agent,
  InterventionActions,
  type BeforeToolCallEvent,
} from "@strands-agents/sdk";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { YOLO_STATE_KEY } from "../src/core/state/yolo.js";
import {
  createFillCredentialsBrowserTool,
  createFillCredentialsCuaTool,
} from "../src/core/tools/credentials/index.js";

test(
  "fill_credentials_cua sends keystrokes to the selected Cua target over gRPC-Web",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hooman-cua-test-"));
    const savedHome = process.env.CUA_HOME;
    const savedPath = process.env.PATH;
    process.env.CUA_HOME = dir;
    process.env.PATH = dir + delimiter + (savedPath ?? "");
    t.after(async () => {
      if (savedHome === undefined) delete process.env.CUA_HOME;
      else process.env.CUA_HOME = savedHome;
      if (savedPath === undefined) delete process.env.PATH;
      else process.env.PATH = savedPath;
      await rm(dir, { recursive: true, force: true });
    });
    const calls: Array<{
      url: string | undefined;
      auth: string | undefined;
      body: Buffer;
    }> = [];
    let grpcStatus = 0;
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      calls.push({
        url: req.url,
        auth: req.headers.authorization,
        body: Buffer.concat(chunks),
      });
      const trailers = Buffer.from(`grpc-status: ${grpcStatus}\r\n`);
      const head = Buffer.alloc(5);
      head[0] = 0x80;
      head.writeUInt32BE(trailers.length, 1);
      res.writeHead(200, { "content-type": "application/grpc-web+proto" });
      res.end(Buffer.concat([Buffer.alloc(5), head, trailers]));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    t.after(
      () =>
        new Promise<void>((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        }),
    );
    const { port } = server.address() as AddressInfo;
    await writeFile(
      join(dir, "do_target.json"),
      JSON.stringify({ provider: "host", name: "host" }),
    );
    await writeFile(
      join(dir, "cua"),
      `#!/bin/sh\n[ "$6" = host ] || exit 1\nprintf '%s' '{"spacesd":{"url":"http://127.0.0.1:${port}/proxy","token":"fixture-token"}}'\n`,
      { mode: 0o700 },
    );
    const text = Buffer.from("synthetic 🧪");
    await writeFile(join(dir, "value"), text);
    const input = {
      secret_cmd: "cat value",
    };
    const tool = createFillCredentialsCuaTool();
    const invoke = (args: typeof input) =>
      runWithCwd(dir, () => tool.invoke(args));
    assert.deepEqual(await invoke(input), { status: "cua_unavailable" });
    await writeFile(join(dir, "host_consented"), "");
    await writeFile(join(dir, "do_target.json"), "{}");
    assert.deepEqual(await invoke(input), {
      status: "cua_target_not_selected",
    });
    await writeFile(
      join(dir, "do_target.json"),
      JSON.stringify({ provider: "host", name: "host" }),
    );
    assert.deepEqual(
      await invoke({ ...input, secret_cmd: "cat value; exit 1" }),
      { status: "secret_command_failed" },
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(await invoke(input), { status: "succeeded" });
    const expected = Buffer.concat([
      Buffer.from([0x12, text.length + 4, 0x0a, text.length]),
      text,
      Buffer.from([0x10, 1]),
    ]);
    const header = Buffer.alloc(5);
    header.writeUInt32BE(expected.length, 1);
    assert.deepEqual(calls[0], {
      url: "/proxy/cua.env.v1.ComputerService/Keyboard",
      auth: "Bearer fixture-token",
      body: Buffer.concat([header, expected]),
    });
    grpcStatus = 7;
    assert.deepEqual(await invoke(input), { status: "failed" });
  },
);

for (const kind of ["named", "environment", "default"] as const)
  test(
    `fill_credentials_browser reuses the ${kind} CLI session without a CDP port`,
    {
      skip:
        !process.env.HOOMAN_TEST_PLAYWRIGHT_CLI &&
        "Set HOOMAN_TEST_PLAYWRIGHT_CLI to run the daemon integration test",
      timeout: 30_000,
    },
    async (t) => {
      const dir = await realpath(
        await mkdtemp(join(tmpdir(), "hooman-browser-fill-test-")),
      );
      if (kind !== "default") await mkdir(join(dir, ".playwright"));
      const session = "credential-fixture";
      const registry = process.env.PWTEST_DAEMON_SESSION_DIR;
      const sessionEnv = process.env.PLAYWRIGHT_CLI_SESSION;
      process.env.PWTEST_DAEMON_SESSION_DIR = join(dir, "registry");
      if (kind === "environment") process.env.PLAYWRIGHT_CLI_SESSION = session;
      else delete process.env.PLAYWRIGHT_CLI_SESSION;
      t.after(() => {
        if (registry === undefined)
          delete process.env.PWTEST_DAEMON_SESSION_DIR;
        else process.env.PWTEST_DAEMON_SESSION_DIR = registry;
        if (sessionEnv === undefined) delete process.env.PLAYWRIGHT_CLI_SESSION;
        else process.env.PLAYWRIGHT_CLI_SESSION = sessionEnv;
      });
      const cli = (...args: string[]) =>
        promisify(execFile)(
          process.env.HOOMAN_TEST_PLAYWRIGHT_CLI!,
          [...(kind === "named" ? [`-s=${session}`] : []), ...args],
          { cwd: dir, timeout: 12000 },
        );
      const secret_cmd = `"${process.execPath}" producer.cjs`;
      const secret = "synthetic credential 🧪";
      const page_url = "https://credential-fixture.test/login";
      const html = `<form><label>Password <input type="password" id="okay"></label></form>`;
      await writeFile(
        join(dir, "credential.json"),
        JSON.stringify({ test: { password: secret } }),
      );
      await writeFile(
        join(dir, "producer.cjs"),
        `const fs = require('node:fs'); process.stdout.write(JSON.parse(fs.readFileSync('credential.json', 'utf8')).test.password); if (process.argv[2]) process.exitCode = 1;`,
      );
      try {
        await cli("open", "about:blank");
        await cli(
          "run-code",
          `async page => {
        await page.route(${JSON.stringify(page_url)}, route => route.fulfill({ contentType: "text/html", body: ${JSON.stringify(html)} }));
        await page.goto(${JSON.stringify(page_url)});
      }`,
        );
        const tool = createFillCredentialsBrowserTool();
        const invoke = (input: Parameters<typeof tool.invoke>[0]) =>
          runWithCwd(dir, () => tool.invoke(input));
        const browser = {
          ...(kind === "named" ? { session } : {}),
          target: "#okay",
        };
        const input = {
          secret_cmd,
          browser,
        };
        assert.deepEqual(
          await invoke({
            ...input,
            browser: { ...browser, session: "missing" },
          }),
          { status: "browser_unavailable" },
        );
        await cli(
          "run-code",
          `async page => page.locator("#okay").evaluate(field => {
        field.value = "replace me";
        field.addEventListener("keydown", () => { field.dataset.typed = "yes"; });
      })`,
        );
        assert.deepEqual(
          await invoke({ ...input, secret_cmd: `${secret_cmd} fail` }),
          { status: "secret_command_failed" },
        );
        const unchanged = await cli(
          "run-code",
          `async page => await page.locator("#okay").inputValue() === "replace me"`,
        );
        assert.match(unchanged.stdout, /### Result\s+true/);
        assert.deepEqual(await invoke(input), { status: "succeeded" });
        const verify = async (typed: boolean) => {
          const { stdout } = await cli(
            "run-code",
            `async page => page.url() === ${JSON.stringify(page_url)} && await page.locator("#okay").evaluate((field, { expected, typed }) => field.value === expected && (field.dataset.typed === "yes") === typed, ${JSON.stringify({ expected: secret, typed })})`,
          );
          assert.match(stdout, /### Result\s+true/);
        };
        await verify(false);
        await cli(
          "run-code",
          `async page => { await page.locator("#okay").fill(""); await page.locator("#okay").focus(); }`,
        );
        assert.deepEqual(
          await invoke({
            ...input,
            browser: { ...browser, target: undefined, action: "type" },
          }),
          { status: "succeeded" },
        );
        await verify(true);
      } finally {
        await cli("close").catch(() => {});
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

test("both credential tools follow standard YOLO approval behavior", async () => {
  const agent = new Agent({ appState: { [YOLO_STATE_KEY]: true } });
  const decisions: string[] = [];
  const intervention = new HoomanToolApprovalIntervention({
    ask: async () => {
      assert.fail("YOLO must not prompt for an ordinary tool");
    },
    onApproved: (_request, _event, decision) => {
      decisions.push(decision);
    },
  });
  for (const name of ["fill_credentials_browser", "fill_credentials_cua"]) {
    const event = {
      agent,
      toolUse: {
        name,
        toolUseId: name,
        input: { secret_cmd: "cat fixture" },
      },
    } as BeforeToolCallEvent;
    assert.deepEqual(
      await intervention.beforeToolCall(event),
      InterventionActions.proceed(),
    );
  }
  assert.deepEqual(decisions, ["auto", "auto"]);
});
