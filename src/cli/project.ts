import type { Command } from "commander";
import { setProjectTrust } from "../core/utils/project-registry.js";
import { finalizeExit } from "./runtime.js";

export function registerProject(program: Command) {
  program
    .command("project")
    .description("Manage project trust.")
    .command("trust")
    .description(
      "Enable this project's hooks, MCP servers and saved approvals in new sessions.",
    )
    .action(() => {
      try {
        const { root } = setProjectTrust(true);
        console.log(`Trusted  ${root}`);
        console.log(
          "Project hooks, MCP servers and saved approvals are enabled for new sessions.",
        );
        finalizeExit(0);
      } catch (error) {
        console.error(
          error instanceof Error ? error.message : "Could not trust project.",
        );
        finalizeExit(1);
      }
    });
}
