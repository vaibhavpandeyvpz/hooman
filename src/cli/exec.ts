import { ExecProgress } from "../exec/progress.js";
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
import { closeAgentSession } from "../core/memory/index.js";
import { runAgentTurn } from "../core/agent/goal.js";
import {
  GOAL_USAGE,
  cliGoalPrompt,
  goalPrompt,
  parseGoal,
} from "../core/prompts/goal.js";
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
      const { bootstrap } = await import("../core/index.js");
      const config = createSessionConfig();
      const progress = new ExecProgress();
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
          interventions: [createToolApprovalIntervention(progress)],
        },
        !goal,
        config,
      );
      if (process.stderr.isTTY) {
        const { BeforeToolCallEvent, AfterToolCallEvent, HookOrder } =
          await import("@strands-agents/sdk");
        agent.addHook(
          BeforeToolCallEvent,
          ({ toolUse, cancel }) => {
            if (!cancel) progress.start(toolUse.toolUseId, toolUse.name);
          },
          { order: HookOrder.SDK_LAST },
        );
        agent.addHook(AfterToolCallEvent, ({ toolUse, result }) =>
          progress.finish(toolUse.toolUseId, result.status === "success"),
        );
      }
      if (canPromptForQuestion()) {
        setAskUserBackend(agent, createExecAskUserBackend(progress));
      }
      setBrowserPreviewBackend(agent, createOsBrowserPreviewBackend());
      // Model weights download progress (llama.cpp GGUF fetch on first use):
      // live single-line updates on a TTY, coarse log lines when piped.
      const stopDownloadProgress = subscribeModelDownloadProgress(
        createModelDownloadLogger({ stream: process.stderr }),
      );
      let exitCode = 0;
      try {
        const outcome = await runAgentTurn(
          agent,
          goal,
          (message) => {
            process.stderr.write(message + "\n");
          },
          async () => {
            const result = await agent.invoke(goal ? goalPrompt(goal) : task);
            if (goal) {
              const answer = result.lastMessage.content.flatMap((block) =>
                block.type === "textBlock"
                  ? [block.text]
                  : block.type === "citationsBlock"
                    ? block.content.map((part) => part.text)
                    : [],
              );
              process.stdout.write(answer.join("\n") + "\n");
            }
          },
        );
        if (goal && !outcome?.passed) exitCode = 1;
      } finally {
        progress.stop();
        stopDownloadProgress();
        await closeAgentSession(agent);
        try {
          await manager.disconnect();
        } catch {}
      }
      finalizeExit(exitCode);
    },
  );
}
