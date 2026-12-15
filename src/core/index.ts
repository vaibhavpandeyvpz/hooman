import type { Agent, InterventionHandler } from "@strands-agents/sdk";
import { Config, type BrowserConfig } from "./config.js";
import type { McpTransport } from "./mcp/types.js";
import { create as createAgent } from "./agent/index.js";
import type { SessionTitleCallback } from "./agent/session-title-plugin.js";
import type { SessionMode } from "./state/session-mode.js";
import {
  createMcpManager,
  type Config as McpServersConfig,
  type Manager as McpConnectionManager,
  type NamedMcpTransport,
} from "./mcp/index.js";
import {
  createRuntimeConfig,
  createRuntimeMcpConfig,
} from "./runtime-config.js";
import { createSkillsRegistry } from "./skills/index.js";
import type { Registry } from "./skills/index.js";
import { system as createSystemPrompt } from "./prompts/index.js";
import type { SystemMode } from "./prompts/system.js";
import { basePath, instructionsMdPath } from "./utils/paths.js";
import { lookupCommandPath } from "./utils/command-path.js";

import { enableDesktopNotifications } from "./notifications/index.js";

export type BootstrapMeta = {
  desktopNotifications?: () => boolean;
  userId?: string;
  sessionId?: string;
  /** When true, seeds `hooman.yolo` on the agent appState (auto-approve tools). */
  yolo?: boolean;
  /** Seeds session mode on agent appState (`agent`, `ask`, or `plan`). */
  mode?: SessionMode;
  interventions?: InterventionHandler[];
  createInterventions?: (deps: {
    manager: McpConnectionManager;
  }) => InterventionHandler[];
  /** Notified when the session-title plugin generates a title for this agent's session. */
  onSessionTitle?: SessionTitleCallback;
  acp?: AcpMeta;
};

export type BootstrapMode = SystemMode;

export type AcpMeta = {
  mcpServers?: NamedMcpTransport[];
  /**
   * Also load the local MCP config (`~/.hooman/mcp.json` plus repo-local
   * `.hooman/mcp.json` overlays) as usual, instead of only session-scoped
   * servers. Enabled when the ACP process was started by the official VS Code
   * extension (`HOOMAN_X_VSCODE=true`).
   */
  vscode?: boolean;
  /**
   * Session was created by Hooman's own daemon (`HOOMAN_X_DAEMON=true`).
   * Selects the daemon system prompt/mode only — MCP tools still come
   * exclusively from session-scoped `mcpServers` (the daemon's local tool
   * proxy), never from local `mcp.json`.
   */
  daemon?: boolean;
  /** Session working directory used to discover repo-local MCP overlays. */
  cwd?: string;
};

function browserMcpArgs(browser: BrowserConfig): string[] {
  const args = ["@playwright/mcp@latest"];
  if (browser.mode === "extension") {
    args.push("--extension");
    if (browser.profile) {
      args.push(`--profile-dir-name=${browser.profile}`);
    }
  }
  return args;
}

function defaultBrowserMcpServer(browser: BrowserConfig): NamedMcpTransport {
  const command = lookupCommandPath("bunx") ? "bunx" : "npx";
  return {
    name: "playwright",
    transport: {
      type: "stdio",
      command,
      args: browserMcpArgs(browser),
    } satisfies McpTransport,
  };
}

export function defaultRuntimeMcpServers(config: Config): NamedMcpTransport[] {
  const { browser, computer } = config.tools;
  const servers = browser.enabled ? [defaultBrowserMcpServer(browser)] : [];
  if (computer.enabled) {
    servers.push({
      name: "computermate",
      transport: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@one710/computermate@0.4.0"],
      },
    });
  }
  return servers;
}

export async function bootstrap(
  mode: BootstrapMode,
  meta: BootstrapMeta,
  print: boolean = false,
  config: Config = createRuntimeConfig(),
): Promise<{
  config: Config;
  agent: Agent;
  mcp: { config: McpServersConfig; manager: McpConnectionManager };
  registry: Registry;
}> {
  const mcpConfig = createRuntimeMcpConfig(meta.acp?.cwd);
  // In ACP mode MCP servers are session-scoped (supplied by the client) and
  // the local mcp.json is skipped — unless the client is a trusted first-party
  // surface that asked for the regular local config to load as well.
  const skipLocalMcpConfig = mode === "acp" && meta.acp?.vscode !== true;
  const mcpManager = createMcpManager(mcpConfig, skipLocalMcpConfig, [
    ...defaultRuntimeMcpServers(config),
    ...(meta.acp?.mcpServers ?? []),
  ]);
  const mcp = { config: mcpConfig, manager: mcpManager };
  const registry = createSkillsRegistry(basePath());
  const systemPromptMode =
    mode === "acp" && meta.acp?.daemon === true ? "daemon" : mode;
  const system = await createSystemPrompt(
    instructionsMdPath(),
    config,
    systemPromptMode,
  );
  const interventions = [
    ...(meta.interventions ?? []),
    ...(meta.createInterventions?.({ manager: mcpManager }) ?? []),
  ];
  const agent = await createAgent(config, system, mcp, print, {
    userId: meta?.userId ?? meta?.sessionId,
    sessionId: meta?.sessionId,
    yolo: meta?.yolo,
    mode: meta?.mode,
    fixedMode: mode === "exec",
    interventions,
    onSessionTitle: meta?.onSessionTitle,
  });
  if (meta.desktopNotifications)
    enableDesktopNotifications(agent, meta.desktopNotifications);
  return { config, agent, mcp, registry };
}
