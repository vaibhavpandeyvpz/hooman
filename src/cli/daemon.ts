import type { Command } from "commander";

import { finalizeExit } from "./runtime.js";
import type { DaemonCliOverrides } from "../daemon/index.js";
import { redirectLogs } from "../core/utils/logging.js";
import { createRuntimeMcpConfig } from "../core/runtime-config.js";
import {
  addCliAgentBootstrapOptions,
  type CliAgentBootstrapFlags,
  applyCliModelAndEffort,
} from "./agent-options.js";
import { AcpDaemonClient } from "../daemon/acp-client.js";
import { createDaemonPermissionHandler } from "../daemon/approvals.js";
import { DaemonDashboardStore } from "../daemon/dashboard/store.js";
import { startDaemonMcpProxy } from "../daemon/mcproxy/index.js";
import { DaemonSessionRegistry } from "../daemon/session-registry.js";
import { createSessionConfig } from "../core/session-config.js";

type DaemonCliFlags = Omit<CliAgentBootstrapFlags, "continue"> & {
  sessionIdle?: string;
  maxActiveSessions?: string;
  mcpProxyPort?: string;
  debug?: boolean;
  dashboard?: boolean;
};

/** Parses a daemon numeric CLI override, throwing on a non-finite/negative value. */
function parseDaemonNonNegativeInt(raw: string, flag: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(
      `Invalid ${flag} "${raw}": expected a non-negative integer.`,
    );
  }
  return parsed;
}

export function registerDaemon(program: Command, cliPath: string) {
  const daemonCommand = program
    .command("daemon")
    .description(
      "Run a background daemon that multiplexes MCP channel notifications across ACP sessions.",
    );
  addCliAgentBootstrapOptions(daemonCommand, "daemon")
    .option(
      "--session-idle <seconds>",
      "Idle seconds before an inactive ACP session closes (0 disables ordinary idle close; pool pressure still evicts).",
    )
    .option(
      "--max-active-sessions <count>",
      "Maximum number of concurrently active ACP sessions.",
    )
    .option(
      "--mcp-proxy-port <port>",
      "Fixed port for the local MCP tool proxy (default: ephemeral).",
    )
    .option(
      "--debug",
      "Log each MCP channel notification payload to the console.",
    )
    .option(
      "--no-dashboard",
      "Disable the interactive terminal dashboard and use plain log output.",
    )
    .action(async (options: DaemonCliFlags) => {
      const useDashboard =
        options.dashboard !== false && Boolean(process.stdout.isTTY);
      // Same as `exec`: console chatter joins the daemon's stderr diagnostics.
      // In dashboard mode raw stderr writes would garble the Ink frame, so
      // diagnostics route into the dashboard's drawer instead (wired below).
      if (!useDashboard) {
        redirectLogs();
      }
      const { main: daemon } = await import("../daemon/index.js");
      const { launchDaemonDashboard } = await import("../daemon/ui/index.js");
      const { createMcpManager } = await import("../core/mcp/index.js");
      const config = createSessionConfig();
      applyCliModelAndEffort(config, options);

      const sessionIdleTimeoutMs =
        options.sessionIdle !== undefined
          ? parseDaemonNonNegativeInt(options.sessionIdle, "--session-idle") *
            1000
          : config.daemon.sessions.timeout;
      const maxActiveSessions =
        options.maxActiveSessions !== undefined
          ? parseDaemonNonNegativeInt(
              options.maxActiveSessions,
              "--max-active-sessions",
            )
          : config.daemon.sessions.max;
      if (maxActiveSessions < 1) {
        throw new Error("--max-active-sessions must be at least 1.");
      }
      const mcpProxyPort =
        options.mcpProxyPort !== undefined
          ? parseDaemonNonNegativeInt(options.mcpProxyPort, "--mcp-proxy-port")
          : (config.daemon.mcproxy.port ?? 0);

      const cliOverrides: DaemonCliOverrides = {
        mode: options.mode,
        model: options.model,
        goal: options.goal,
        effort: options.effort,
        yolo: options.yolo,
      };

      const dashboard = useDashboard ? new DaemonDashboardStore() : undefined;
      dashboard?.setPoolMax(maxActiveSessions);

      const manager = createMcpManager(createRuntimeMcpConfig());
      let acpClient!: AcpDaemonClient;
      const registry = new DaemonSessionRegistry({
        maxActiveSessions,
        idleTimeoutMs: sessionIdleTimeoutMs,
        onClose: async (_externalKey, acpSessionId) => {
          try {
            await acpClient.closeSession(acpSessionId);
          } catch {}
        },
        onEvent: dashboard
          ? (event) => {
              dashboard.setPoolStats(registry.poolStats());
              switch (event.type) {
                case "slot_waiting":
                  dashboard.onWaitingSlot(event.externalKey);
                  break;
                case "idle":
                  dashboard.onIdle(event.externalKey);
                  break;
                case "disposed":
                  dashboard.onDisposed(event.externalKey, event.reason);
                  break;
                default:
                  break;
              }
            }
          : undefined,
      });
      await registry.hydrate();

      const dashboardHandle = dashboard
        ? launchDaemonDashboard(dashboard, () => {
            // Simulates the same SIGINT the terminal would send on Ctrl+C, so
            // the dashboard's `q`/Ctrl+C key drives the exact shutdown path
            // `daemon()`'s stopper promise already listens for.
            process.kill(process.pid, "SIGINT");
          })
        : undefined;
      const mcpRefreshTimer = dashboard
        ? setInterval(
            () => dashboard.setMcpServerCount(manager.clients.size),
            2000,
          )
        : undefined;
      mcpRefreshTimer?.unref?.();

      try {
        const proxy = await startDaemonMcpProxy(manager, {
          port: mcpProxyPort,
        });
        acpClient = new AcpDaemonClient({
          cliPath,
          cwd: process.cwd(),
          onPermissionRequest: createDaemonPermissionHandler(manager, registry),
          onSessionUpdate: (notification) => {
            if (!dashboard) {
              return;
            }
            const externalKey = registry.externalKeyForAcpSession(
              notification.sessionId,
            );
            if (externalKey) {
              dashboard.onAcpUpdate(externalKey, notification);
            }
          },
          onChildStderr: (line) => {
            if (dashboard) {
              dashboard.addDiagnostic(`[acp] ${line}`);
            } else {
              process.stderr.write(`[daemon:acp] ${line}\n`);
            }
          },
          onChildConnected: () => dashboard?.setAcpChildState("connected"),
          onChildExit: () => {
            dashboard?.setAcpChildState("reconnecting");
            registry.invalidateRuntimes();
          },
        });
        try {
          await daemon({
            manager,
            acpClient,
            registry,
            mcpServer: proxy.mcpServer,
            cwd: process.cwd(),
            session: options.session,
            cliOverrides,
            debug: Boolean(options.debug),
            dashboard,
          });
        } finally {
          await acpClient.close();
          await proxy.close();
        }
      } finally {
        if (mcpRefreshTimer) {
          clearInterval(mcpRefreshTimer);
        }
        dashboardHandle?.stop();
        try {
          await manager.disconnect();
        } catch {}
      }
      finalizeExit(0);
    });
}
