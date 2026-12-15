import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Config } from "../src/core/config.js";
import { defaultRuntimeMcpServers } from "../src/core/index.js";

test("desktop control is opt-in and independent of Playwright", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-computer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = new Config(join(dir, "config.json"));
  assert.deepEqual(defaultRuntimeMcpServers(config), []);
  config.update({ tools: { ...config.tools, computer: { enabled: true } } });
  config.reload();
  assert.deepEqual(defaultRuntimeMcpServers(config), [
    {
      name: "computermate",
      transport: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@one710/computermate@0.4.0"],
      },
    },
  ]);
  config.update({
    tools: {
      ...config.tools,
      browser: { ...config.tools.browser, enabled: true },
    },
  });
  assert.deepEqual(
    defaultRuntimeMcpServers(config).map((s) => s.name),
    ["playwright", "computermate"],
  );
  config.update({ tools: { ...config.tools, computer: { enabled: false } } });
  assert.deepEqual(
    defaultRuntimeMcpServers(config).map((s) => s.name),
    ["playwright"],
  );
});
