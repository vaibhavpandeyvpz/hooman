import type { Command } from "commander";

import { finalizeExit } from "./runtime.js";
import { quietChatLogs } from "../core/utils/logging.js";

export async function runSetup() {
  quietChatLogs();
  const { onboard } = await import("../onboarding/index.js");
  return onboard();
}

export async function runSetupCommand() {
  const ok = await runSetup();
  finalizeExit(ok ? 0 : 1);
}

export function registerSetup(program: Command) {
  program
    .command("setup")
    .description(
      "Run first-run setup to create ~/.hooman/config.json (inference and optional web search).",
    )
    .action(runSetupCommand);
}
