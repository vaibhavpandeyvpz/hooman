import type { NamedMcpTransport } from "../mcp/config.js";
import { mcpServerPrefix } from "../mcp/prefixed-mcp-tool.js";
import type { Plugin } from "./loader.js";
import { PluginRegistry, type InstalledPlugin } from "./registry.js";

export { loadPlugin, type Plugin as AgentPlugin } from "./loader.js";
export { PluginRegistry, type InstalledPlugin };

export function resolvePlugins(cwd?: string) {
  try {
    return new PluginRegistry(cwd).resolve();
  } catch (error) {
    console.warn("Cannot load plugin registry:", error);
    return [];
  }
}

export function pluginServers(
  plugins: Plugin[],
  existing: NamedMcpTransport[],
) {
  const used = new Set(existing.map((server) => mcpServerPrefix(server.name)));
  const servers: NamedMcpTransport[] = [];
  for (const plugin of plugins) {
    for (const server of plugin.servers) {
      const key = mcpServerPrefix(server.name);
      if (used.has(key)) {
        console.warn(`Skipping conflicting plugin MCP server: ${server.name}`);
        continue;
      }
      used.add(key);
      servers.push(server);
    }
  }
  return servers;
}

export function pluginLabel({
  name,
  displayName,
}: {
  name: string;
  displayName?: string;
}) {
  const label = displayName?.trim();
  return label && label !== name ? `${label} (${name})` : name;
}

export function describeInstallation(item: InstalledPlugin) {
  return [
    pluginLabel(item),
    item.version,
    item.enabled ? "enabled" : "disabled",
    item.project ? "project" : "global",
  ]
    .filter(Boolean)
    .join("  ");
}
