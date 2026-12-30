import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { loadCommandHooks } from "../src/core/agent/hook-config.js";
import {
  listProjects,
  projectId,
  projectRegistryPath,
  projectTrust,
  resetProjectRegistryCache,
  setProjectTrust,
} from "../src/core/utils/project-registry.js";
import { settingsDocument } from "../src/desktop/main/settings.js";
import {
  loadConfigState,
  saveProjectTrust,
} from "../src/vscode/src/settings-document.js";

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

test("project commands select the git root, persist trust and preserve IDs across processes", (t) => {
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
  assert.match(cli("list"), /No projects registered/);
  assert.equal(existsSync(projectRegistryPath()), false);
  assert.ok(cli("trust").includes(root));
  const id = projectId(cwd);
  assert.deepEqual(listProjects(), [{ id, root, trusted: true }]);
  assert.deepEqual(
    cli("list")
      .trim()
      .split(/\s{2,}/),
    ["Trusted", root],
  );
  assert.ok(cli("untrust").includes(root));
  assert.deepEqual(listProjects(), [{ id, root, trusted: false }]);
});

test("VS Code and Desktop settings share trust without touching either config file", (t) => {
  const { home, root, cwd } = setup(t);
  const config = join(home, "config.json");
  const projectConfig = join(cwd, ".hooman", "config.json");
  const refresh = { type: "refresh" };
  const state = () => loadConfigState(config, "{}", cwd).projectTrust;
  assert.equal(loadConfigState(config, "{}").projectTrust, undefined);
  assert.deepEqual(state(), { root, trusted: false });
  mkdirSync(join(root, ".hooman"));
  writeFileSync(
    join(root, ".hooman", "hooks.json"),
    JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
      hooks: { Stop: [{ command: "node" }] },
    }),
  );
  const id = projectId(cwd);
  saveProjectTrust(cwd, root, true);
  assert.equal(loadCommandHooks(cwd).length, 1);
  for (const local of [false, true]) {
    const desktop = settingsDocument("config", cwd, local, refresh);
    assert.ok("projectTrust" in desktop);
    assert.deepEqual(desktop.projectTrust, { root, trusted: true });
  }
  const change = (root: string, trusted: unknown) =>
    settingsDocument("config", cwd, true, {
      type: "setProjectTrust",
      root,
      trusted,
    });
  change(root, false);
  assert.equal(loadCommandHooks(cwd).length, 0);
  assert.deepEqual(state(), { root, trusted: false });
  assert.throws(() => change(home, true), /project changed/);
  assert.throws(() => change(root, "true"));
  assert.throws(() => saveProjectTrust(undefined, root, true));
  assert.throws(() => saveProjectTrust(cwd, home, true), /project changed/);
  assert.deepEqual(listProjects(), [{ id, root, trusted: false }]);
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(projectConfig), false);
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
  assert.equal(listProjects().length, 2);
  writeFileSync(projectRegistryPath(), "{");
  assert.equal(projectTrust(other).trusted, false);
  assert.throws(() => setProjectTrust(true, cwd));
  assert.equal(readFileSync(projectRegistryPath(), "utf8"), "{");
});
