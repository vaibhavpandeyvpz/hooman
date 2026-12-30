import type { Agent, InterventionHandler } from "@strands-agents/sdk";
import { Config } from "./config.js";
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

import { enableDesktopNotifications } from "./notifications/index.js";
import {
  resolvePlugins,
  pluginServers,
  type AgentPlugin,
} from "./plugins/index.js";
import type { Skill } from "@strands-agents/sdk/vended-plugins/skills";

export type BootstrapMeta = {
  /** Additional instructions retained when the system prompt is rebuilt. */
  instructions?: string;
  mcpServers?: readonly NamedMcpTransport[];
  plugins?: readonly AgentPlugin[];
  skills?: readonly Skill[];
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
  workspaceRoots?: readonly string[];
  /** The desktop app also manages and loads local MCP servers. */
  desktop?: boolean;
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
  const workspaceRoots = meta.acp?.vscode
    ? (meta.acp.workspaceRoots ?? [])
    : undefined;
  const mcpConfig = createRuntimeMcpConfig(meta.acp?.cwd, workspaceRoots);
  // In ACP mode MCP servers are session-scoped (supplied by the client) and
  // the local mcp.json is skipped — unless the client is a trusted first-party
  // surface that asked for the regular local config to load as well.
  const skipLocalMcpConfig =
    mode === "acp" && meta.acp?.vscode !== true && meta.acp?.desktop !== true;
  const plugins =
    skipLocalMcpConfig || meta.acp?.daemon ? [] : resolvePlugins(meta.acp?.cwd);
  for (const plugin of meta.plugins ?? []) {
    if (plugins.some((item) => item.manifest.name === plugin.manifest.name))
      throw new Error("Duplicate plugin: " + plugin.manifest.name);
    plugins.push(plugin);
  }
  const supplied = [
    ...(meta.acp?.mcpServers ?? []),
    ...(meta.mcpServers ?? []),
  ];
  const mcpManager = createMcpManager(mcpConfig, skipLocalMcpConfig, [
    ...supplied,
    ...(plugins.length
      ? pluginServers(plugins, [...mcpConfig.list(), ...supplied])
      : []),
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
    instructions: meta.instructions,
    skills: meta.skills,
    plugins,
    workspaceRoots,
    userId: meta?.userId ?? meta?.sessionId,
    sessionId: meta?.sessionId,
    yolo: meta?.yolo,
    mode: meta?.mode,
    fixedMode: mode === "exec",
    interventions,
    onSessionTitle: meta?.onSessionTitle,
  }).catch(async (error) => {
    // Model setup can fail after MCP discovery has started.
    await mcpManager.disconnect().catch(() => {});
    throw error;
  });
  if (meta.desktopNotifications)
    enableDesktopNotifications(agent, meta.desktopNotifications);
  return { config, agent, mcp, registry };
}
