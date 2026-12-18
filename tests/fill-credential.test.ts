import { assertInvalidInput } from "./fixtures/invalid-input.js";
import assert from "node:assert/strict";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { secrets } from "../src/core/secrets/index.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  Agent,
  InterventionActions,
  BeforeToolCallEvent,
} from "@strands-agents/sdk";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { YOLO_STATE_KEY } from "../src/core/state/yolo.js";
import { createFillCredentialTool } from "../src/core/tools/credentials/index.js";
import { resolveAgentDesktopExecutable } from "../src/core/tools/credentials/backends/desktop.js";

test(
  "Windows resolves the packaged Agent Desktop binary for the current architecture",
  { skip: process.platform !== "win32" },
  async (t) => {
    let manifest: string;
    try {
      manifest = import.meta.resolve("agent-desktop/package.json");
    } catch {
      return t.skip("Optional agent-desktop package is absent");
    }
    assert.equal(
      await resolveAgentDesktopExecutable(),
      fileURLToPath(
        new URL(`./bin/agent-desktop-win32-${process.arch}.exe`, manifest),
      ),
    );
  },
);

test(
  "fill_credential transfers a named secret privately over Agent Desktop stdin",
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
    t.mock.method(secrets, "get", async () => Buffer.from(value));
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
        new URL(
          "../src/core/tools/credentials/backends/desktop.ts",
          import.meta.url,
        ),
      ),
      modulePath,
    );
    await symlink(
      fileURLToPath(new URL("../node_modules/zod", import.meta.url)),
      join(runtime, "node_modules", "zod"),
    );
    const { fillDesktopCredential } = (await import(
      pathToFileURL(modulePath).href
    )) as typeof import("../src/core/tools/credentials/backends/desktop.js");
    const tool = createFillCredentialTool({ desktop: fillDesktopCredential });
    const args = {
      source_type: "secret",
      source: "test:fixture",
      target_type: "desktop_app",
      target: "@s123:e1",
    } as const;
    const invoke = (input: Parameters<typeof tool.invoke>[0]) =>
      runWithCwd(dir, () => tool.invoke(input));
    assert.deepEqual(await invoke({ ...args, session: "traced" }), {
      status: "desktop_session_requires_no_trace",
    });
    await assert.rejects(readFile(join(dir, "observed")), { code: "ENOENT" });
    assert.deepEqual(await invoke(args), { status: "succeeded" });
    assert.deepEqual(
      JSON.parse(await readFile(join(dir, "observed"), "utf8")),
      { args: ["type", "@s123:e1", "--stdin"], data: value },
    );
    assert.deepEqual(
      await invoke({
        ...args,
        action: "set-value",
        session: "untraced",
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

test("the desktop credential tool follows standard YOLO approval behavior", async () => {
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
  const event = new BeforeToolCallEvent({
    agent,
    tool: undefined,
    invocationState: {},
    toolUse: {
      name: "fill_credential",
      toolUseId: "fill_credential",
      input: {
        source_type: "secret",
        source: "test:fixture",
        target_type: "desktop_app",
        target: "@s123:e1",
      },
    },
  });
  assert.deepEqual(
    await intervention.beforeToolCall(event),
    InterventionActions.proceed(),
  );
  assert.deepEqual(decisions, ["auto"]);
});

test("fill_credential validates target and secret arguments before reading and returns status only", async (t) => {
  const value = "synthetic 🧪";
  const get = t.mock.method(secrets, "get", async () => Buffer.from(value));
  const observed: { target: unknown; value: string; buffer: Buffer }[] = [];
  async function fill(target: unknown, buffer: Buffer) {
    observed.push({ target, value: buffer.toString(), buffer });
    return { status: "succeeded" as const, privateOutput: value };
  }
  const tool = createFillCredentialTool({ browser: fill, desktop: fill });
  const input = {
    source_type: "secret",
    source: "ask_user:work",
    target_type: "browser",
    target: "#token",
  } as const;
  for (const extra of [
    { field: "username" },
    { field: "password" },
    { action: "type" },
    { source: "crypt:encryption_key" },
    { source_type: "command" },
    { target_type: "desktop_app" },
    { target_type: "desktop" },
    { target: " " },
  ])
    await assertInvalidInput(tool, { ...input, ...extra });
  assert.equal(get.mock.callCount(), 0);
  assert.deepEqual(await tool.invoke(input), { status: "succeeded" });
  assert.deepEqual(
    await tool.invoke({
      ...input,
      target_type: "desktop_app",
      target: "@s123:e1",
    }),
    { status: "succeeded" },
  );
  assert.deepEqual(
    observed.map((item) => item.target),
    [
      { target: "#token", session: undefined },
      { ref: "@s123:e1", action: "type", session: undefined },
    ],
  );
  for (const item of observed) {
    assert.equal(item.value, value);
    assert.ok(item.buffer.every((byte) => byte === 0));
  }
  assert.deepEqual(
    get.mock.calls.map((call) => call.arguments),
    [
      ["ask_user", "work"],
      ["ask_user", "work"],
    ],
  );
});
