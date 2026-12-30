import type { Command } from "commander";
import {
  listProjects,
  setProjectTrust,
} from "../core/utils/project-registry.js";
import { finalizeExit } from "./runtime.js";

export function registerProject(program: Command) {
  const project = program
    .command("project")
    .description(
      "List registered projects and manage trust for project hooks.",
    );

  function action(run: () => void) {
    return () => {
      try {
        run();
        finalizeExit(0);
      } catch (error) {
        console.error(
          error instanceof Error ? error.message : "Project command failed.",
        );
        finalizeExit(1);
      }
    };
  }

  project
    .command("list")
    .description("Show registered project roots and their trust status.")
    .action(
      action(() => {
        const projects = listProjects();
        if (!projects.length) console.log("No projects registered.");
        for (const { root, trusted } of projects)
          console.log(`${trusted ? "Trusted  " : "Untrusted"}  ${root}`);
      }),
    );

  for (const trusted of [true, false]) {
    project
      .command(trusted ? "trust" : "untrust")
      .description(
        trusted
          ? "Allow this project's hook commands to run as your user in new sessions."
          : "Disable this project's hooks for new sessions.",
      )
      .action(
        action(() => {
          const { root } = setProjectTrust(trusted);
          console.log(`${trusted ? "Trusted" : "Untrusted"}  ${root}`);
          console.log(
            `Project hooks are ${trusted ? "enabled" : "disabled"} for new sessions.`,
          );
        }),
      );
  }
}
