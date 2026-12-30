import type { Command } from "commander";
import type {
  AgentPlugin,
  InstalledPlugin,
  PluginRegistry,
} from "../core/plugins/index.js";
import { finalizeExit } from "./runtime.js";

type Options = { project?: boolean; trust?: boolean; subdir?: string };
async function show(plugin: AgentPlugin, entry?: InstalledPlugin) {
  const { pluginLabel } = await import("../core/plugins/index.js");
  const { version, description } = plugin.manifest;
  console.log(
    [pluginLabel(plugin.manifest), version, description]
      .filter(Boolean)
      .join(" · "),
  );
  if (entry) {
    console.log(entry.source, entry.commit ?? "");
    console.log("SHA-256", entry.digest);
    console.log(
      entry.project ?? "Global",
      entry.enabled ? "enabled" : "disabled",
    );
  }
  for (const skill of plugin.skills) console.log("Skill", "/" + skill.name);
  for (const agent of plugin.subagents)
    console.log("Subagent", agent.id, agent.name);
  for (const { name, transport } of plugin.servers)
    console.log(
      "MCP",
      name,
      transport.type,
      transport.type === "stdio"
        ? JSON.stringify([transport.command, ...(transport.args ?? [])])
        : transport.url,
    );
  for (const hook of plugin.handlers)
    console.log(
      "Hook",
      hook.event,
      JSON.stringify([hook.command, ...hook.args]),
    );
  for (const issue of plugin.diagnostics) console.error(issue);
}

export function registerPlugin(program: Command) {
  const cmd = program
    .command("plugin")
    .description("Manage Agent Plugins for new sessions.");
  function action(
    run: (
      registry: PluginRegistry,
      arg: string,
      options: Options,
    ) => Promise<void> | void,
  ) {
    return async (arg: string, options: Options) => {
      try {
        const { PluginRegistry } = await import("../core/plugins/index.js");
        await run(new PluginRegistry(), arg, options);
        finalizeExit(0);
      } catch (error) {
        console.error(
          error instanceof Error ? error.message : "Plugin command failed.",
        );
        finalizeExit(1);
      }
    };
  }
  cmd
    .command("validate <directory>")
    .description("Check a local package without launching it.")
    .action(
      action(async (_, directory) => {
        const { loadPlugin } = await import("../core/plugins/index.js");
        const plugin = loadPlugin(directory);
        await show(plugin);
        if (plugin.diagnostics.length)
          throw Error("Plugin has validation issues.");
      }),
    );
  cmd
    .command("list")
    .description("List global and current project installations.")
    .action(
      action(async (registry) => {
        const { describeInstallation } =
          await import("../core/plugins/index.js");
        console.log(
          registry.list().map(describeInstallation).join("\n") ||
            "No plugins installed.",
        );
      }),
    );
  const scoped = (syntax: string) =>
    cmd
      .command(syntax)
      .option("--project", "Manage the current project's installation.");
  scoped("info <name>")
    .description("Inspect an installed plugin and its revision.")
    .action(
      action(async (registry, name, { project }) => {
        const entry = registry.get(name, project);
        await show(registry.inspect(entry), entry);
      }),
    );
  for (const verb of ["install", "update"]) {
    const install = verb === "install";
    const sub = scoped(install ? "install <source>" : "update <name>")
      .description(
        install
          ? "Install a directory, owner/repo or HTTPS Git URL."
          : "Refresh a plugin from its recorded source.",
      )
      .option("--trust", "Allow executable hooks and MCP for this revision.");
    if (install)
      sub.option("--subdir <path>", "Plugin directory within the source.");
    sub.action(
      action(async (registry, arg, options) => {
        const { entry, plugin } = install
          ? await registry.install(arg, options)
          : await registry.update(arg, options.project, options.trust);
        await show(plugin, entry);
        if (!entry.enabled)
          console.log(
            `Review before enabling. Run hooman plugin enable ${entry.name}${entry.project ? " --project" : ""} to trust this revision, including commands and connections. Hooks can read prompts and tool data and allow discretionary tool calls.`,
          );
      }),
    );
  }
  for (const verb of ["enable", "disable", "uninstall"]) {
    scoped(verb + " <name>")
      .description(
        verb === "enable"
          ? "Trust this revision, including commands and MCP connections."
          : verb === "disable"
            ? "Deactivate this plugin."
            : "Remove this installation.",
      )
      .action(
        action(async (registry, name, { project }) => {
          if (verb === "uninstall") await registry.uninstall(name, project);
          else await registry.setEnabled(name, verb === "enable", project);
          console.log(
            `${name} ${verb === "uninstall" ? "uninstalled" : verb + "d"}. Changes apply to new sessions.`,
          );
        }),
      );
  }
}
