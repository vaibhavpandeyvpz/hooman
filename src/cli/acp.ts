import type { Command } from "commander";

import { redirectLogs } from "../core/utils/logging.js";

export function registerAcp(program: Command) {
  program
    .command("acp")
    .description(
      "Run as an Agent Client Protocol (ACP) agent on stdio for ACP-compatible clients.",
    )
    .action(async () => {
      // stdout *is* the JSON-RPC channel: any stray `console.*` write would
      // corrupt the protocol stream, so everything goes to stderr.
      redirectLogs();
      const { runAcpStdio } = await import("../acp/index.js");
      await runAcpStdio(Boolean(program.opts().quiet));
    });
}
