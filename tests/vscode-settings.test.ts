import assert from "node:assert/strict";
import { test } from "node:test";
import { join, resolve } from "node:path";
import { scopeForPath } from "../src/vscode/src/settings-paths.js";

test("VS Code distinguishes global settings from projects with similar paths", (t) => {
  const previous = process.env.HOOMAN_HOME;
  t.after(() => {
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
  });
  const home = resolve("Fixture", ".hooman");
  process.env.HOOMAN_HOME = home;
  const uriPath = process.platform === "win32" ? home.toLowerCase() : home;
  assert.equal(scopeForPath(join(uriPath, "config.json")), "global");
  assert.equal(scopeForPath(join(home + "-other", "config.json")), "project");
  assert.equal(
    scopeForPath(join(home, "repo", ".hooman", "config.json")),
    "project",
  );
});
