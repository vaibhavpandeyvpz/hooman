import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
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
  createFillCredentialsDesktopTool,
} from "../src/core/tools/credentials/index.js";

test(
  "fill_credentials_desktop transfers stdout privately over Agent Desktop stdin",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hooman-desktop-test-"));
    const savedSession = process.env.AGENT_DESKTOP_SESSION;
    delete process.env.AGENT_DESKTOP_SESSION;
    t.after(async () => {
      if (savedSession === undefined) delete process.env.AGENT_DESKTOP_SESSION;
      else process.env.AGENT_DESKTOP_SESSION = savedSession;
      await rm(dir, { recursive: true, force: true });
    });
    const value = "synthetic 🧪\n";
    await writeFile(join(dir, "value"), value);
    const runtime = join(dir, "runtime");
    const packageDir = join(runtime, "node_modules", "agent-desktop");
    await mkdir(join(packageDir, "bin"), { recursive: true });
    await writeFile(
      join(packageDir, "package.json"),
      '{"name":"agent-desktop"}',
    );
    await writeFile(
      join(packageDir, "bin", "agent-desktop"),
      `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.join(' ') === 'session list') {
  console.log(JSON.stringify({ok:true,data:{sessions:[{session_id:'untraced',trace:'off',ended_at:null},{session_id:'traced',trace:'on',ended_at:null}]}}));
} else {
  const data = fs.readFileSync(0, 'utf8');
  fs.writeFileSync('observed', JSON.stringify({args,data}));
  process.stdout.write(data);
  process.stderr.write(data);
}
`,
      { mode: 0o700 },
    );
    const modulePath = join(runtime, "desktop.mts");
    await copyFile(
      fileURLToPath(
        new URL("../src/core/tools/credentials/desktop.ts", import.meta.url),
      ),
      modulePath,
    );
    await symlink(
      fileURLToPath(new URL("../node_modules/zod", import.meta.url)),
      join(runtime, "node_modules", "zod"),
    );
    const { desktopTargetSchema, fillDesktopCredential } = (await import(
      pathToFileURL(modulePath).href
    )) as typeof import("../src/core/tools/credentials/desktop.js");
    const args = { secret_cmd: "cat value", desktop: { ref: "@s123:e1" } };
    const invoke = (
      input: typeof args & { desktop: { action?: string; session?: string } },
    ) =>
      fillDesktopCredential(
        desktopTargetSchema.parse(input.desktop),
        Buffer.from(value),
        dir,
        AbortSignal.timeout(5000),
      );
    assert.deepEqual(
      await invoke({
        ...args,
        desktop: { ...args.desktop, session: "traced" },
      }),
      { status: "desktop_session_requires_no_trace" },
    );
    assert.deepEqual(
      await runWithCwd(dir, () =>
        createFillCredentialsDesktopTool().invoke({
          ...args,
          secret_cmd: "cat value; exit 1",
        }),
      ),
      { status: "secret_command_failed" },
    );
    await assert.rejects(readFile(join(dir, "observed")), { code: "ENOENT" });
    assert.deepEqual(await invoke(args), { status: "succeeded" });
    assert.deepEqual(
      JSON.parse(await readFile(join(dir, "observed"), "utf8")),
      { args: ["type", "@s123:e1", "--stdin"], data: value },
    );
    assert.deepEqual(
      await invoke({
        ...args,
        desktop: { ...args.desktop, action: "set-value", session: "untraced" },
      }),
      { status: "succeeded" },
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(dir, "observed"), "utf8")),
      {
        args: ["--session", "untraced", "set-value", "@s123:e1", "--stdin"],
        data: value,
      },
    );
    const alternate = join(dir, "node_modules", "agent-desktop");
    await mkdir(join(alternate, "bin"), { recursive: true });
    await copyFile(
      join(packageDir, "package.json"),
      join(alternate, "package.json"),
    );
    await copyFile(
      join(packageDir, "bin", "agent-desktop"),
      join(alternate, "bin", "agent-desktop"),
    );
    await rm(join(dir, "observed"));
    await rm(join(packageDir, "bin", "agent-desktop"));
    assert.deepEqual(await invoke(args), { status: "desktop_unavailable" });
    await assert.rejects(readFile(join(dir, "observed")), { code: "ENOENT" });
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
  for (const name of ["fill_credentials_browser", "fill_credentials_desktop"]) {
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
