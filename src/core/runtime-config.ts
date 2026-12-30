import { realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { getCwd } from "./utils/cwd-context.js";
import { mcpFileRestriction } from "./mcp/trust.js";
import { Config, type ConfigOptions } from "./config.js";
import { Config as McpConfig } from "./mcp/config.js";
import { APP_FOLDER, configJsonPath, mcpJsonPath } from "./utils/paths.js";
import { discoverWalkUpFiles } from "./utils/discover-files.js";

export type RuntimeConfigSources = {
  config: { primaryPath: string; overlayPaths: string[] };
  mcp: { primaryPath: string; overlayPaths: string[] };
};

function overlayPathsFor(
  filename: string,
  primaryPath: string,
  cwd: string = getCwd(),
): string[] {
  const primaryResolved = resolve(primaryPath);
  return discoverWalkUpFiles(join(APP_FOLDER, filename), cwd)
    .map((path) => resolve(path))
    .filter((path) => path !== primaryResolved);
}

// Anchor discovery to the same physical checkout as hooks and project IDs.
export function mcpOverlayPaths(cwd: string): string[] {
  let folder: string;
  try {
    folder = realpathSync(cwd);
  } catch {
    return [];
  }
  const path = mcpJsonPath();
  return overlayPathsFor(basename(path), path, folder);
}

export function runtimeConfigOptions(cwd: string = getCwd()): ConfigOptions {
  const path = configJsonPath();
  return {
    overlayPaths: overlayPathsFor(basename(path), path, cwd),
  };
}

export function runtimeConfigSources(
  cwd: string = getCwd(),
): RuntimeConfigSources {
  const configPath = configJsonPath();
  const mcpPath = mcpJsonPath();
  return {
    config: {
      primaryPath: configPath,
      overlayPaths: overlayPathsFor(basename(configPath), configPath, cwd),
    },
    mcp: {
      primaryPath: mcpPath,
      overlayPaths: mcpOverlayPaths(cwd).filter(
        (path) => !mcpFileRestriction(path),
      ),
    },
  };
}

export function createRuntimeConfig(cwd: string = getCwd()): Config {
  return new Config(configJsonPath(), runtimeConfigOptions(cwd));
}

export function createRuntimeMcpConfig(
  cwd: string = getCwd(),
  workspaceRoots?: readonly string[],
): McpConfig {
  const path = mcpJsonPath();
  return new McpConfig(path, {
    overlayPaths: () => mcpOverlayPaths(cwd),
    restriction: (file) => mcpFileRestriction(file, workspaceRoots),
    projectPath: resolve(cwd, APP_FOLDER, basename(path)),
  });
}

// Only construct this when a user explicitly opens the editor. Never attach it to a manager.
export function createMcpEditorConfig(cwd: string = getCwd()): McpConfig {
  const path = mcpJsonPath();
  return new McpConfig(path, {
    overlayPaths: () => mcpOverlayPaths(cwd),
    projectPath: resolve(cwd, APP_FOLDER, basename(path)),
  });
}
