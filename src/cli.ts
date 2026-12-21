#!/usr/bin/env node

import { fileURLToPath } from "node:url";

// The extension always starts this entry point on the critical path to chat.
// Avoid loading Ink, setup, daemon and the other command implementations.
const args = process.argv.slice(2);
if (
  args[0] === "acp" &&
  (args.length === 1 || (args.length === 2 && args[1] === "--quiet"))
) {
  const { patchSdkLogger, redirectLogs } =
    await import("./core/utils/logging.js");
  redirectLogs();
  patchSdkLogger();
  const { runAcpStdio } = await import("./acp/index.js");
  await runAcpStdio(args.includes("--quiet"));
} else if (args.length === 1 && args[0] === "management") {
  const { redirectLogs } = await import("./core/utils/logging.js");
  redirectLogs();
  const { runManagementStdio } =
    await import("./desktop/management/management-agent.js");
  await runManagementStdio();
} else {
  const { runCli } = await import("./cli/index.js");
  await runCli(process.argv, fileURLToPath(import.meta.url));
}
