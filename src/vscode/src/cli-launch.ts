import { existsSync } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

/** How to spawn the Hooman CLI. */
export interface HoomanLaunch {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  shell?: boolean;
}

/** Mark the process as the official VS Code host. */
function launchEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...extra,
    HOOMAN_X_VSCODE: "true",
  };
}

declare const HOOMAN_DEV_BUILD: boolean;

/** Watch builds use the repository CLI. Release builds always use the VSIX runtime. */
function bundledCliPath(): string {
  if (HOOMAN_DEV_BUILD) {
    const local = path.resolve(__dirname, "../../../dist/cli.js");
    if (!existsSync(local))
      throw new Error(
        "Run npm run build in the Hooman repository before debugging the extension.",
      );
    return local;
  }
  const cliPath = path.resolve(__dirname, "../runtime/dist/cli.js");
  if (!existsSync(cliPath)) {
    throw new Error(
      `The bundled Hooman CLI is missing (${cliPath}). Reinstall the extension or set hooman.acp.command to a local CLI.`,
    );
  }
  return cliPath;
}

/**
 * Resolve how to launch the Hooman CLI for a subcommand.
 *
 * An explicit override is honoured verbatim. Otherwise the extension runs the
 * version-matched CLI packaged in its platform-specific VSIX.
 */
export async function resolveHoomanLaunch(
  trailingArgs: string[],
  options: { userSettingsOnly?: boolean } = {},
): Promise<HoomanLaunch> {
  const config = vscode.workspace.getConfiguration("hooman");
  // A workspace must never choose the process that receives vault input.
  const read = <T>(key: string) =>
    options.userSettingsOnly
      ? config.inspect<T>(key)?.globalValue
      : config.get<T>(key);
  const override = (read<string>("acp.command") ?? "").trim();
  if (override) {
    const baseArgs = read<string[]>("acp.args") ?? ["hoomanjs", "acp"];
    const stripped =
      baseArgs.length > 0 && baseArgs[baseArgs.length - 1] === "acp"
        ? baseArgs.slice(0, -1)
        : baseArgs;
    return {
      command: override,
      args: [...stripped, ...trailingArgs],
      env: launchEnv(),
    };
  }

  return {
    command: process.execPath,
    args: [bundledCliPath(), ...trailingArgs],
    env: launchEnv({ ELECTRON_RUN_AS_NODE: "1" }),
  };
}
