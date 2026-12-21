import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ManagementClient } from "../dist/main/management-client.js";
import { ProjectRegistry } from "../dist/main/project-registry.js";

const runtime = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "../resources/runtime"),
);
const win = process.platform === "win32";
test(
  "Bundled management and ACP run on a clean profile",
  { timeout: 180000 },
  async (context) => {
    const cwd = await mkdtemp(path.join(tmpdir(), "hooman runtime "));
    const home = path.join(cwd, "home");
    const spec = (command) => ({
      command: path.join(runtime, win ? "node.exe" : "node"),
      args: [path.join(runtime, "app/dist/cli.js"), command],
      cwd,
      env: {
        PATH: win
          ? path.join(process.env.SystemRoot, "System32")
          : "/usr/bin:/bin",
        SystemRoot: process.env.SystemRoot,
        HOME: cwd,
        USERPROFILE: cwd,
        TEMP: tmpdir(),
        TMP: tmpdir(),
        HOOMAN_HOME: home,
        HOOMAN_X_DESKTOP: "true",
      },
    });
    const { command, env } = spec("management");
    const npx = path.join(runtime, "node_modules/npm/bin/npx-cli.js");
    assert.match(
      execFileSync(command, [npx, "--version"], { cwd, env, encoding: "utf8" }),
      /^\d+\./,
    );
    const management = new ManagementClient(spec("management"));
    const projects = new ProjectRegistry(
      () => spec("acp"),
      async () => {
        throw new Error("Unexpected permission request");
      },
    );
    context.after(async () => {
      projects.stopAll();
      management.stop();
      await rm(cwd, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    });
    assert.equal((await management.setupStatus()).configured, false);
    await management.setup({ provider: "llama-cpp", providerOptions: {} });
    assert.equal((await management.setupStatus()).configured, true);
    await assert.rejects(
      management.setup({ provider: "llama-cpp", providerOptions: {} }),
    );
    const model = (await management.getConfig()).llms[0];
    await management.upsertLlm({
      ...model,
      name: "new default",
      default: true,
    });
    assert.deepEqual(
      (await management.getConfig()).llms
        .filter((llm) => llm.default)
        .map((llm) => llm.name),
      ["new default"],
    );
    const transport = {
      type: "stdio",
      command: "example",
      env: { EXAMPLE: "private" },
    };
    await management.upsertMcpServer("test", transport);
    const [server] = await management.listMcpServers();
    assert.notEqual(server.transport.env.EXAMPLE, "private");
    await management.upsertMcpServer("test", server.transport);
    const disk = JSON.parse(
      await readFile(path.join(home, "mcp.json"), "utf8"),
    );
    assert.equal(disk.mcpServers.test.env.EXAMPLE, "private");
    await management.deleteMcpServer("test");
    const project = await projects.openProject(cwd);
    try {
      const { sessionId, configOptions } = await projects.newSession(
        project.id,
      );
      assert.ok(sessionId);
      assert.equal(
        configOptions.find((option) => option.id === "model").currentValue,
        "new default",
      );
      await projects.setConfigOption(project.id, sessionId, "mode", "ask");
      await projects.closeSession(project.id, sessionId);
    } catch (error) {
      console.error(project.supervisor.recentStderr);
      throw error;
    }
  },
);
