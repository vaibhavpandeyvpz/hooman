import { ExecProgress } from "../exec/progress.js";
import type { Command } from "commander";

import { createExecApproval } from "../exec/approvals.js";
import { openExternalBrowser } from "../core/utils/browser.js";
import { isKnownSessionMode } from "../core/modes/schema.js";
import {
  canPromptForQuestion,
  createExecAskUserBackend,
} from "../exec/questions.js";
import { GOAL_USAGE, cliGoalPrompt, parseGoal } from "../core/prompts/goal.js";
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
  cliReasoningEffort,
  resolveCliSessionId,
} from "./agent-options.js";
import { finalizeExit, terminalNotificationsEnabled } from "./runtime.js";

export function registerExec(program: Command) {
  const execCommand = program
    .command("exec")
    .description("Bootstrap an agent and run a single prompt.")
    .argument("[prompt]", "Prompt to run. Required unless --goal is provided.");
  addCliAgentBootstrapOptions(execCommand, "interactive").action(
    async (prompt: string | undefined, options: CliAgentBootstrapFlags) => {
      const task = cliGoalPrompt(prompt, options.goal);
      if (!task?.trim())
        return execCommand.error("Provide a prompt or --goal <text>.");
      const goal = parseGoal(task);
      if (goal === "") return execCommand.error(GOAL_USAGE);
      // Keep third-party `console.*` chatter (e.g. the Hugging Face Hub's
      // "Downloading …" lines) off stdout, which carries the agent output.
      redirectLogs();
      const { exec } = await import("../sdk/index.js");
      const progress = new ExecProgress();
      if (!isKnownSessionMode(options.mode))
        return execCommand.error("Unknown mode: " + options.mode);
      // The CLI remembers explicit model choices. The SDK itself uses session overrides.
      const model = options.model?.trim() || undefined;
      if (model) applyCliModelAndEffort(createSessionConfig(), { model });
      const sessionId = await resolveCliSessionId(options);
      // Model weights download progress (llama.cpp GGUF fetch on first use):
      // live single-line updates on a TTY, coarse log lines when piped.
      const stopDownloadProgress = subscribeModelDownloadProgress(
        createModelDownloadLogger({ stream: process.stderr }),
      );
      let exitCode = 0;
      try {
        const result = await exec(goal ?? task, {
          sessionId,
          mode: options.mode,
          model,
          effort: cliReasoningEffort(options.effort),
          yolo: options.yolo,
          approve: createExecApproval(progress),
          goal: Boolean(goal),
          onGoalProgress(message) {
            process.stderr.write(message + "\n");
          },
          host: {
            print: !goal,
            desktopNotifications: () => terminalNotificationsEnabled(program),
            questions: canPromptForQuestion()
              ? createExecAskUserBackend(progress)
              : undefined,
            openBrowser: openExternalBrowser,
            ...(process.stderr.isTTY && {
              onToolStart: (id, name) => progress.start(id, name),
              onToolEnd: (id, success) => progress.finish(id, success),
            }),
          },
        });
        if (goal) {
          process.stdout.write(result.text + "\n");
          if (!result.goalMet) exitCode = 1;
        }
      } finally {
        progress.stop();
        stopDownloadProgress();
      }
      finalizeExit(exitCode);
    },
  );
}
