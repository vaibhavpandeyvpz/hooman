import { readFile } from "node:fs/promises";
import { Command } from "commander";
import { patchSdkLogger } from "../core/utils/logging.js";
import { finalizeExit } from "./runtime.js";
import { registerExec } from "./exec.js";
import { registerChat } from "./chat.js";
import { registerPasswords } from "./passwd.js";
import { registerSecrets } from "./secret.js";
import { registerSessions } from "./sessions.js";
import { registerConfig } from "./config.js";
import { registerSetup, runSetup } from "./setup.js";
import { registerDaemon } from "./daemon.js";
import { registerMcp } from "./mcp.js";
import { registerProject } from "./project.js";
import { registerPlugin } from "./plugin.js";
import { registerAcp } from "./acp.js";

async function readPackageMeta(): Promise<{
  name: string;
  description: string;
  version: string;
}> {
  const packageUrl = new URL("../../package.json", import.meta.url);
  const pkg = JSON.parse(await readFile(packageUrl, "utf8")) as {
    bin?: string | Record<string, string>;
    name?: string;
    description?: string;
    version?: string;
  };
  const commandName =
    typeof pkg.bin === "string"
      ? pkg.name
      : pkg.bin && typeof pkg.bin === "object"
        ? Object.keys(pkg.bin)[0]
        : undefined;
  return {
    name: commandName ?? pkg.name ?? "hooman",
    description: pkg.description ?? "Hooman CLI",
    version: pkg.version ?? "0.0.0",
  };
}

export async function createProgram(cliPath: string) {
  const packageMeta = await readPackageMeta();
  const program = new Command()
    .name(packageMeta.name)
    .option(
      "--quiet",
      "Suppress desktop notifications without changing command output.",
    )
    .description(packageMeta.description)
    .version(packageMeta.version, "-v, --version")
    .showHelpAfterError(true);
  registerExec(program);
  registerChat(program);
  registerPasswords(program);
  registerSecrets(program);
  registerSessions(program);
  registerConfig(program);
  registerSetup(program);
  registerDaemon(program, cliPath);
  registerMcp(program);
  registerPlugin(program);
  registerProject(program);
  registerAcp(program);
  for (const cmd of program.commands) {
    cmd.helpGroup(
      ["chat", "exec", "sessions", "session"].includes(cmd.name())
        ? "Conversations:"
        : ["daemon", "acp", "mcp", "plugin"].includes(cmd.name())
          ? "Integrations:"
          : "Setup and credentials:",
    );
  }
  program.addHelpText(
    "after",
    () => `
Examples:
  ${program.name()} setup
  ${program.name()} chat
  ${program.name()} --goal "Summarize this project in three bullets"
  ${program.name()} exec "Summarize the changes in this project"
  ${program.name()} config
  ${program.name()} project trust
  ${program.name()} mcp status
  ${program.name()} daemon --no-dashboard`,
  );
  return program;
}

export async function runCli(argv: string[], cliPath: string) {
  const program = await createProgram(cliPath);
  patchSdkLogger();
  if (argv.slice(2).every((arg) => arg === "--quiet")) {
    const { hasOnboardingConfig } =
      await import("../core/utils/onboarding-config.js");
    if (!hasOnboardingConfig() && !(await runSetup())) {
      finalizeExit(1);
      return;
    }
    argv = [...argv, "chat"];
  }
  const first = argv.slice(2).find((arg) => arg !== "--quiet");
  if (first === "--goal" || first?.startsWith("--goal=")) {
    argv = [...argv.slice(0, 2), "chat", ...argv.slice(2)];
  }
  await program.parseAsync(argv);
}
