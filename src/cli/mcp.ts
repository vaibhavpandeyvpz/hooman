import { isAcpVscodeHost, workspaceRoots } from "../acp/meta/vscode.js";
import { mcpFileRestriction } from "../core/mcp/trust.js";
import { existsSync } from "node:fs";
import { type Command, Option } from "commander";
import type { Manager } from "../core/mcp/index.js";
import {
  createRuntimeMcpConfig,
  mcpOverlayPaths,
} from "../core/runtime-config.js";
import { finalizeExit } from "./runtime.js";

async function withManager(
  action: (manager: Manager) => Promise<void>,
  file?: string,
) {
  const { createMcpManager, Config } = await import("../core/mcp/index.js");
  let manager: Manager | undefined;
  let code = 1;
  try {
    if (file !== undefined && (!file || !existsSync(file)))
      throw new Error("MCP configuration file not found.");
    const roots = isAcpVscodeHost()
      ? workspaceRoots(
          JSON.parse(process.env.HOOMAN_X_VSCODE_TRUSTED_FOLDERS ?? "[]"),
        )
      : undefined;
    const restriction = (path: string) => mcpFileRestriction(path, roots);
    if (file) {
      const reason = restriction(file);
      if (reason) {
        console.error(reason);
        return;
      }
    }
    if (!file) {
      const reason = mcpOverlayPaths(process.cwd())
        .map(restriction)
        .find(Boolean);
      if (reason) console.warn(reason);
    }
    const config = file
      ? new Config(file, { restriction })
      : createRuntimeMcpConfig(process.cwd(), roots);
    const { pluginServers, resolvePlugins } =
      await import("../core/plugins/index.js");
    manager = createMcpManager(
      config,
      false,
      file ? [] : pluginServers(resolvePlugins(), config.list()),
    );
    await action(manager);
    code = 0;
  } catch (error) {
    console.error(
      manager && error instanceof Error
        ? error.message
        : "Cannot read the MCP configuration. Check the file path and JSON.",
    );
  } finally {
    await manager?.disconnect().catch(() => undefined);
    finalizeExit(code);
  }
}

export function registerMcp(program: Command) {
  const mcp = program
    .command("mcp")
    .description("Manage MCP server authentication and status.");

  mcp
    .command("auth")
    .description("Authenticate a remote MCP server with OAuth.")
    .argument("<server>", "Configured MCP server name.")
    .option("--file <path>", "Read only this MCP configuration file.")
    .action(async (serverName: string, options: { file?: string }) => {
      await withManager(async (manager) => {
        await manager.authenticate(serverName.trim());
        console.log(`Authenticated MCP server "${serverName.trim()}".`);
      }, options.file);
    });

  mcp
    .command("logout")
    .description("Remove stored OAuth credentials for a remote MCP server.")
    .argument("<server>", "Configured MCP server name.")
    .addOption(
      new Option(
        "--scope <scope>",
        "Credentials to clear: all, client, tokens, or discovery.",
      )
        .choices(["all", "client", "tokens", "discovery"])
        .default("all"),
    )
    .action(
      async (
        serverName: string,
        options: { scope: "all" | "client" | "tokens" | "discovery" },
      ) => {
        await withManager(async (manager) => {
          await manager.logout(serverName.trim(), options.scope);
          console.log(
            `Cleared ${options.scope} OAuth credentials for MCP server "${serverName.trim()}".`,
          );
        });
      },
    );

  mcp
    .command("status")
    .description("Show OAuth status or test a server by listing its tools.")
    .option(
      "--test <server>",
      "Connect to one server (may start its local command).",
    )
    .option("--file <path>", "Read only this MCP configuration file.")
    .action(async (options: { test?: string; file?: string }) => {
      await withManager(async (manager) => {
        if (options.test !== undefined) {
          console.log(await manager.testConnection(options.test.trim()));
          return;
        }
        const statuses = await manager.listAuthStatuses();
        if (statuses.length === 0) {
          console.log("No MCP servers configured.");
          return;
        }
        for (const status of statuses) {
          console.log(
            `${status.name}\t${status.transportType}\t${status.status}`,
          );
        }
      }, options.file);
    });
}
