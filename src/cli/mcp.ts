import { type Command, Option } from "commander";
import type { Manager } from "../core/mcp/index.js";
import { createRuntimeMcpConfig } from "../core/runtime-config.js";
import { finalizeExit } from "./runtime.js";

async function withManager(action: (manager: Manager) => Promise<void>) {
  const { createMcpManager } = await import("../core/mcp/index.js");
  const manager = createMcpManager(createRuntimeMcpConfig());
  try {
    await action(manager);
  } finally {
    await manager.disconnect().catch(() => undefined);
    finalizeExit(0);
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
    .action(async (serverName: string) => {
      await withManager(async (manager) => {
        await manager.authenticate(serverName.trim());
        console.log(`Authenticated MCP server "${serverName.trim()}".`);
      });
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
    .description("Show OAuth status for configured MCP servers.")
    .action(async () => {
      await withManager(async (manager) => {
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
      });
    });
}
