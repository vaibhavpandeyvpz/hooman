import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Agent, BeforeToolCallEvent } from "@strands-agents/sdk";
import { getAllowlist } from "../src/core/approvals/allowlist.js";
import { HoomanToolApprovalIntervention } from "../src/core/approvals/intervention.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { loadCommandHooks } from "../src/core/agent/hook-config.js";
import {
  projectId,
  projectRegistryPath,
  projectTrust,
  resetProjectRegistryCache,
  setProjectTrust,
} from "../src/core/utils/project-registry.js";
import { settingsDocument } from "../src/desktop/main/settings.js";
import { loadMcpDocument } from "../src/vscode/src/settings-document.js";
import {
  createRuntimeMcpConfig,
  runtimeConfigSources,
} from "../src/core/runtime-config.js";
import { createMcpManager } from "../src/core/mcp/index.js";
import { mcpFileRestriction } from "../src/core/mcp/trust.js";
import { workspaceRoots } from "../src/acp/meta/vscode.js";
import { emptyMcpFile } from "../src/core/mcp/types.js";

function setup(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hooman-trust-")));
  const home = join(dir, "home");
  const root = join(dir, "my repo");
  const cwd = join(root, "packages", "one");
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const old = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(() => {
    if (old === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = old;
    resetProjectRegistryCache();
    rmSync(dir, { recursive: true, force: true });
  });
  return { home, root, cwd };
}

test("project trust selects the git root, persists trust and preserves IDs across processes", (t) => {
  const { root, cwd } = setup(t);
  const cli = (action: string) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        import.meta.resolve("tsx"),
        fileURLToPath(new URL("../src/cli.ts", import.meta.url)),
        "project",
        action,
      ],
      { cwd, encoding: "utf8", windowsHide: true },
    );
  const help = cli("--help");
  assert.match(help, /trust/);
  assert.doesNotMatch(help, /untrust|\blist\b/);
  assert.equal(existsSync(projectRegistryPath()), false);
  const id = projectId(cwd);
  assert.ok(cli("trust").includes(root));
  resetProjectRegistryCache();
  assert.deepEqual(projectTrust(cwd), { root, trusted: true });
  assert.equal(projectId(cwd), id);
});

test("a project ID leaves trust undecided until a decline or grant is saved", (t) => {
  const { root, cwd, home } = setup(t);
  const id = projectId(cwd);
  const record = () =>
    JSON.parse(readFileSync(projectRegistryPath(), "utf8")).projects[root];
  assert.deepEqual(record(), { id });
  assert.equal(projectTrust(root).trusted, undefined);
  setProjectTrust(false, cwd, root);
  resetProjectRegistryCache();
  projectId(home);
  assert.deepEqual(record(), { id, trusted: false });
  assert.deepEqual(projectTrust(root), { root, trusted: false });
  assert.equal(projectTrust(home).trusted, undefined);
  setProjectTrust(true, root);
  assert.deepEqual(record(), { id, trusted: true });
});

function mcpText(command: string, args?: string[]) {
  return JSON.stringify({
    ...emptyMcpFile(),
    mcpServers: { demo: { type: "stdio", command, args } },
  });
}

function approveShell(
  cwd: string,
  workspaceRoots?: string[],
  onPrompt?: () => void,
) {
  return runWithCwd(cwd, async () => {
    let scope: string | undefined;
    let decision: string | undefined;
    const handler = new HoomanToolApprovalIntervention({
      workspaceRoots,
      ask: async (request) => {
        scope = request.alwaysScope;
        onPrompt?.();
        return "always";
      },
      onApproved: (_request, _event, result) => {
        decision = result;
      },
    });
    await handler.beforeToolCall(
      new BeforeToolCallEvent({
        agent: new Agent(),
        tool: undefined,
        invocationState: {},
        toolUse: {
          name: "shell",
          toolUseId: "test",
          input: { command: "git status" },
        },
      }),
    );
    return { decision, scope };
  });
}

test("always allow uses the project root across sessions, never the profile or another project", async (t) => {
  const { root, cwd, home } = setup(t);
  setProjectTrust(true, root);
  const other = join(home, "standalone");
  mkdirSync(other);
  setProjectTrust(true, other);
  const global = join(home, "allowlist.json");
  const legacy = JSON.stringify({ shell: ["*"] });
  writeFileSync(global, legacy);
  const file = join(root, ".hooman", "allowlist.json");
  const standalone = join(other, ".hooman", "allowlist.json");
  const grant = { decision: "always", scope: "shell · git status *" };
  assert.deepEqual(await approveShell(cwd), grant);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    shell: ["git status *"],
  });
  assert.equal(existsSync(join(cwd, ".hooman")), false);
  assert.equal(existsSync(standalone), false);
  const [same, different] = await Promise.all([
    approveShell(root),
    approveShell(other),
  ]);
  assert.equal(same.decision, "auto");
  assert.deepEqual(different, grant);
  assert.equal(readFileSync(standalone, "utf8"), readFileSync(file, "utf8"));
  await runWithCwd(cwd, async () => getAllowlist().clear());
  assert.equal((await approveShell(other)).decision, "auto");
  assert.deepEqual(await approveShell(root), grant);
  assert.equal(readFileSync(global, "utf8"), legacy);
});

test("approval rules follow project and editor trust, including changes during a prompt", async (t) => {
  const { root, cwd } = setup(t);
  const once = { decision: "allow", scope: undefined };
  assert.deepEqual(await approveShell(cwd), once);
  assert.equal(existsSync(join(root, ".hooman")), false);
  setProjectTrust(false, root);
  assert.equal((await approveShell(cwd, [root])).decision, "always");
  assert.equal(projectTrust(root).trusted, false);
  assert.deepEqual(await approveShell(cwd), once);
  assert.equal((await approveShell(cwd, [root])).decision, "auto");
  setProjectTrust(true, root);
  assert.deepEqual(await approveShell(cwd, []), once);
  assert.equal((await approveShell(cwd)).decision, "auto");
  await runWithCwd(cwd, async () => getAllowlist().clear());
  const result = await approveShell(cwd, undefined, () =>
    setProjectTrust(false, root),
  );
  assert.equal(result.decision, "allow");
  assert.deepEqual(
    JSON.parse(readFileSync(join(root, ".hooman", "allowlist.json"), "utf8")),
    {},
  );
});

test("a linked .hooman directory cannot supply or receive project approvals", async (t) => {
  const { root, home } = setup(t);
  setProjectTrust(true, root);
  const file = join(home, "allowlist.json");
  const original = JSON.stringify({ shell: ["*"] });
  writeFileSync(file, original);
  symlinkSync(home, join(root, ".hooman"), "junction");
  assert.deepEqual(await approveShell(root), {
    decision: "allow",
    scope: undefined,
  });
  assert.equal(readFileSync(file, "utf8"), original);
});

test("runtime skips untrusted files before parsing and rechecks overlays on reload", async (t) => {
  const { home, root, cwd } = setup(t);
  const global = join(home, "mcp.json");
  const top = join(root, ".hooman", "mcp.json");
  const local = join(cwd, ".hooman", "mcp.json");
  for (const dir of [home, join(root, ".hooman"), join(cwd, ".hooman")])
    mkdirSync(dir);
  writeFileSync(global, mcpText("global"));
  writeFileSync(top, mcpText("root"));
  writeFileSync(local, "{");
  assert.deepEqual(runtimeConfigSources(cwd).mcp.overlayPaths, []);
  const config = createRuntimeMcpConfig(cwd);
  const manager = createMcpManager(config);
  assert.equal(config.getEntry("demo")?.sourcePath, global);
  assert.equal(
    loadMcpDocument(global, mcpText("global"), cwd).servers[0]?.shadowedBy,
    undefined,
  );
  const marker = join(home, "started");
  writeFileSync(
    local,
    mcpText(process.execPath, [
      "-e",
      "require('node:fs').writeFileSync(process.argv[1],'started')",
      marker,
    ]),
  );
  const editor = settingsDocument("mcp", cwd, true, { type: "refresh" });
  assert.ok("servers" in editor);
  assert.equal(editor.servers[0]?.name, "demo");
  assert.match(editor.restriction ?? "", /inactive/);
  for (const type of ["testServer", "authenticate", "logout"]) {
    assert.throws(
      () => settingsDocument("mcp", cwd, true, { type, name: "demo" }),
      /inactive/,
    );
  }
  setProjectTrust(true, cwd);
  config.reload();
  assert.deepEqual(runtimeConfigSources(cwd).mcp.overlayPaths, [top, local]);
  assert.equal(config.getEntry("demo")?.sourcePath, local);
  assert.doesNotThrow(() =>
    settingsDocument("mcp", cwd, true, { type: "testServer", name: "demo" }),
  );
  manager.reload();
  setProjectTrust(false, root);
  await assert.rejects(manager.testConnection("demo"), /connect/i);
  assert.equal(existsSync(marker), false);
  config.reload();
  assert.equal(config.getEntry("demo")?.sourcePath, global);
  await manager.disconnect();
});

test("VS Code workspace trust replaces saved trust for MCP and hooks without changing it", (t) => {
  const { root, cwd, home } = setup(t);
  mkdirSync(join(root, ".hooman"));
  const path = join(root, ".hooman", "mcp.json");
  writeFileSync(path, mcpText("project"));
  writeFileSync(
    join(root, ".hooman", "hooks.json"),
    JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
      hooks: { Stop: [{ command: "node" }] },
    }),
  );
  const check = (roots: string[], expected: boolean) => {
    const before = readFileSync(projectRegistryPath(), "utf8");
    assert.equal(!!createRuntimeMcpConfig(cwd, roots).get("demo"), expected);
    assert.equal(
      loadCommandHooks(cwd, undefined, roots).length,
      Number(expected),
    );
    assert.equal(
      !loadMcpDocument(path, mcpText("project"), cwd, roots).restriction,
      expected,
    );
    assert.equal(readFileSync(projectRegistryPath(), "utf8"), before);
  };
  setProjectTrust(false, root);
  check([home, root], true);
  assert.equal(projectTrust(root).trusted, false);
  setProjectTrust(true, cwd);
  check([], false);
  check([cwd], false);
  check([root + "-other"], false);
  check(workspaceRoots([root, 42]), false);
  assert.equal(projectTrust(root).trusted, true);
  assert.throws(() => setProjectTrust(true, cwd, home), /project changed/);
});

test("a project MCP directory cannot redirect discovery outside a trusted root", (t) => {
  const { root, home } = setup(t);
  mkdirSync(home);
  const external = join(home, "external");
  mkdirSync(external);
  writeFileSync(join(external, "mcp.json"), mcpText("redirected"));
  symlinkSync(external, join(root, ".hooman"), "junction");
  setProjectTrust(true, root);
  assert.equal(createRuntimeMcpConfig(root).get("demo"), undefined);
  assert.equal(createRuntimeMcpConfig(root, [root]).get("demo"), undefined);
});

test("explicit MCP files require their own project trust even from a trusted cwd", (t) => {
  const { root, cwd, home } = setup(t);
  mkdirSync(join(root, ".hooman"));
  const file = join(root, ".hooman", "mcp.json");
  writeFileSync(file, "{");
  const other = join(home, "other");
  mkdirSync(other, { recursive: true });
  setProjectTrust(true, other);
  assert.equal(mcpFileRestriction(join(home, "mcp.json")), undefined);
  assert.ok(mcpFileRestriction(file));
  for (const args of [
    ["status", "--test", "demo"],
    ["auth", "demo"],
  ]) {
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [
            "--import",
            import.meta.resolve("tsx"),
            fileURLToPath(new URL("../src/cli.ts", import.meta.url)),
            "mcp",
            ...args,
            "--file",
            file,
          ],
          { cwd: other, windowsHide: true, stdio: "pipe" },
        ),
      /Project MCP servers are inactive/,
    );
  }
  writeFileSync(file, mcpText("project"));
  const statusFromEditor = (folders: string[]) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        import.meta.resolve("tsx"),
        fileURLToPath(new URL("../src/cli.ts", import.meta.url)),
        "mcp",
        "status",
        "--file",
        file,
      ],
      {
        cwd: other,
        windowsHide: true,
        stdio: "pipe",
        encoding: "utf8",
        env: {
          ...process.env,
          HOOMAN_X_VSCODE: "true",
          HOOMAN_X_VSCODE_TRUSTED_FOLDERS: JSON.stringify(folders),
        },
      },
    );
  assert.match(statusFromEditor([root]), /demo\s+stdio/);
  assert.equal(projectTrust(cwd).trusted, undefined);
  setProjectTrust(true, cwd);
  assert.equal(mcpFileRestriction(file), undefined);
  assert.throws(() => statusFromEditor([]), /trusted VS Code workspace/);
});

test("trust edits preserve other roots and refuse to overwrite corrupt JSON", (t) => {
  const { home, cwd, root } = setup(t);
  const other = join(home, "scratch");
  mkdirSync(other, { recursive: true });
  const id = projectId(other);
  setProjectTrust(true, other);
  setProjectTrust(true, cwd);
  setProjectTrust(false, root);
  assert.deepEqual(projectTrust(other), { root: other, trusted: true });
  assert.equal(projectId(other), id);
  assert.equal(projectTrust(root).trusted, false);
  writeFileSync(projectRegistryPath(), "{");
  assert.equal(projectTrust(other).trusted, false);
  assert.throws(() => setProjectTrust(true, cwd));
  assert.equal(readFileSync(projectRegistryPath(), "utf8"), "{");
});
