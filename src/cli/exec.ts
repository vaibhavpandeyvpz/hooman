import type { Command } from "commander";

import { createToolApprovalIntervention } from "../exec/approvals.js";
import { setAskUserBackend } from "../core/tools/ask-user.js";
import {
  createOsBrowserPreviewBackend,
  setBrowserPreviewBackend,
} from "../core/utils/browser.js";
import {
  canPromptForQuestion,
  createExecAskUserBackend,
} from "../exec/questions.js";
import {
  flushAgentMemory,
  runWithAgentMemoryScope,
} from "../core/memory/index.js";
import { createSessionConfig } from "../core/session-config.js";
import {
  createModelDownloadLogger,
  subscribeModelDownloadProgress,
} from "../core/utils/download-progress.js";
import { redirectLogs } from "../core/utils/logging.js";
import {
  addCliAgentBootstrapOptions,
  type CliAgentBootstrapFlags,
  applyCliModelAndEffort,
  resolveCliSessionId,
} from "./agent-options.js";
import { finalizeExit, terminalNotificationsEnabled } from "./runtime.js";

export function registerExec(program: Command) {
  const execCommand = program
    .command("exec")
    .description("Bootstrap an agent and run a single prompt.")
    .argument("<prompt>", "Prompt to run once.");
  addCliAgentBootstrapOptions(execCommand, "interactive").action(
    async (prompt: string, options: CliAgentBootstrapFlags) => {
      // Keep third-party `console.*` chatter (e.g. the Hugging Face Hub's
      // "Downloading …" lines) off stdout, which carries the agent output.
      redirectLogs();
      const { bootstrap } = await import("../core/index.js");
      const config = createSessionConfig();
      applyCliModelAndEffort(config, options);
      const sessionId =
        (await resolveCliSessionId(options)) || crypto.randomUUID();
      const {
        agent,
        mcp: { manager },
      } = await bootstrap(
        "exec",
        {
          userId: "default",
          sessionId,
          yolo: Boolean(options.yolo),
          mode: options.mode,
          desktopNotifications: () => terminalNotificationsEnabled(program),
          interventions: [createToolApprovalIntervention()],
        },
        true,
        config,
      );
      if (canPromptForQuestion()) {
        setAskUserBackend(agent, createExecAskUserBackend());
      }
      setBrowserPreviewBackend(agent, createOsBrowserPreviewBackend());
      // Model weights download progress (llama.cpp GGUF fetch on first use):
      // live single-line updates on a TTY, coarse log lines when piped.
      const stopDownloadProgress = subscribeModelDownloadProgress(
        createModelDownloadLogger({ stream: process.stderr }),
      );
      try {
        await runWithAgentMemoryScope(agent, () => agent.invoke(prompt));
      } finally {
        stopDownloadProgress();
        try {
          await flushAgentMemory(agent);
        } catch {}
        try {
          await manager.disconnect();
        } catch {}
      }
      finalizeExit(0);
    },
  );
}
