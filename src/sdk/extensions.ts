import { resolve } from "node:path";
import { Skill } from "@strands-agents/sdk/vended-plugins/skills";
import { loadPlugin } from "../core/plugins/index.js";
import { emptyMcpFile, parseMcpFile } from "../core/mcp/types.js";
import type { NamedMcpTransport } from "../core/mcp/config.js";
import type { Manager } from "../core/mcp/manager.js";
import type { HoomanOptions, HoomanSkill } from "./index.js";

function loadSkill(cwd: string, source: string | HoomanSkill): Skill {
  if (typeof source === "string") {
    return Skill.fromFile(resolve(cwd, source), { strict: true });
  }
  const { name, description, instructions } = source;
  if (!name?.trim() || !description?.trim() || !instructions?.trim())
    throw new Error(
      "An inline skill requires a name, description and instructions.",
    );
  // Use the file loader's naming rules for inline skills too.
  return Skill.fromContent(
    [
      "---",
      "name: " + JSON.stringify(name),
      "description: " + JSON.stringify(description),
      "---",
      instructions,
    ].join("\n"),
    { strict: true },
  );
}

export function sessionExtensions(cwd: string, options: HoomanOptions) {
  const skills = (options.skills ?? []).map((source) => loadSkill(cwd, source));
  if (new Set(skills.map((skill) => skill.name)).size !== skills.length)
    throw new Error("Duplicate session skill name.");

  const plugins = (options.plugins ?? []).map((directory) => {
    const root = resolve(cwd, directory);
    const plugin = loadPlugin(root, {
      dataDirectory: resolve(root, ".plugin-data"),
      activate: true,
    });
    if (plugin.diagnostics.length)
      throw new Error(directory + ": " + plugin.diagnostics.join("; "));
    return plugin;
  });
  const { mcpServers } = parseMcpFile({
    ...emptyMcpFile(),
    mcpServers: options.mcpServers ?? {},
  });
  const servers: NamedMcpTransport[] = Object.entries(mcpServers).map(
    ([name, transport]) => ({
      name,
      transport:
        transport.type === "stdio"
          ? { ...transport, cwd: resolve(cwd, transport.cwd ?? ".") }
          : transport,
    }),
  );
  return { plugins, skills, mcpServers: servers };
}

/** The first turn should see the app's servers without waiting for unrelated profile servers. */
export async function connectExtensions(
  manager: Manager,
  extensions: ReturnType<typeof sessionExtensions>,
) {
  const names = new Set(
    [
      ...extensions.mcpServers,
      ...extensions.plugins.flatMap((plugin) => plugin.servers),
    ].map((server) => server.name),
  );
  if (!names.size) return;
  await manager.waitForDiscovery(10000, names);
  const states = manager.discoveryStates();
  for (const name of names) {
    const state = states.find((s) => s.name === name);
    if (state?.status !== "connected")
      throw new Error(
        `MCP server "${name}" failed to connect: ${state?.error ?? state?.status ?? "not registered"}`,
      );
  }
}
