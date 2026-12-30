import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { APP_FOLDER, mcpJsonPath } from "../utils/paths.js";
import { isProjectTrusted } from "../utils/project-registry.js";

export function mcpFileRestriction(
  file: string,
  workspaceRoots?: readonly string[],
): string | undefined {
  const path = resolve(file);
  if (relative(mcpJsonPath(), path) === "") return;
  const directory = dirname(path);
  const cwd =
    basename(directory) === APP_FOLDER ? dirname(directory) : directory;
  if (!isProjectTrusted(cwd, workspaceRoots)) {
    return workspaceRoots === undefined
      ? "Project MCP servers are inactive. Review the project, then use /trust or hooman project trust."
      : "Project MCP servers are inactive. Open the project root in a trusted VS Code workspace.";
  }
  try {
    if (existsSync(path) && relative(path, realpathSync(path)) !== "")
      return "Symlinked project MCP files are inactive.";
  } catch {
    return "Cannot resolve the project MCP file.";
  }
}
