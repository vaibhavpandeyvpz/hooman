import type { Command } from "commander";
import { cliGoalPrompt } from "../core/prompts/goal.js";

import {
  ChatApprovalController,
  createChatApprovalIntervention,
} from "../chat/approvals.js";
import {
  ChatQuestionController,
  createChatAskUserBackend,
} from "../chat/questions.js";
import { setAskUserBackend } from "../core/tools/ask-user.js";
import {
  createOsBrowserPreviewBackend,
  setBrowserPreviewBackend,
} from "../core/utils/browser.js";
import {
  ChatTurnSteeringController,
  createChatTurnSteeringIntervention,
} from "../chat/steering.js";
import { createSessionConfig } from "../core/session-config.js";
import { getModeState, type SessionMode } from "../core/state/session-mode.js";
import { isYoloEnabled } from "../core/state/yolo.js";
import { closeAgentSession } from "../core/memory/index.js";
import { quietChatLogs } from "../core/utils/logging.js";
import {
  addCliAgentBootstrapOptions,
  type CliAgentBootstrapFlags,
  applyCliModelAndEffort,
  resolveCliSessionId,
} from "./agent-options.js";
import { finalizeExit, terminalNotificationsEnabled } from "./runtime.js";

export function registerChat(program: Command) {
  const chatCommand = program
    .command("chat")
    .description("Start an interactive, stateful CLI chat session.")
    .argument("[prompt]", "Optional initial prompt to run after startup.");
  addCliAgentBootstrapOptions(chatCommand, "interactive").action(
    async (prompt: string | undefined, options: CliAgentBootstrapFlags) => {
      // Ink owns stdout: drop console/SDK chatter instead of redirecting it —
      // raw stderr writes would garble the live frame (see quietChatLogs).
      quietChatLogs();
      const { chat } = await import("../chat/index.js");
      const { bootstrap } = await import("../core/index.js");
      const config = createSessionConfig();
      applyCliModelAndEffort(config, options);
      let currentSessionId =
        (await resolveCliSessionId(options)) || crypto.randomUUID();
      let currentPrompt = cliGoalPrompt(
        prompt?.trim() || undefined,
        options.goal,
      );
      let currentYolo = Boolean(options.yolo);
      let currentMode = options.mode as SessionMode;
      while (true) {
        const approvals = new ChatApprovalController();
        const questions = new ChatQuestionController();
        const steering = new ChatTurnSteeringController();
        const {
          agent,
          mcp: { manager },
          registry,
        } = await bootstrap(
          "default",
          {
            userId: "default",
            sessionId: currentSessionId,
            desktopNotifications: () => terminalNotificationsEnabled(program),
            yolo: currentYolo,
            mode: currentMode,
            interventions: [
              createChatApprovalIntervention(approvals),
              createChatTurnSteeringIntervention(steering),
            ],
          },
          false,
          config,
        );
        setAskUserBackend(agent, createChatAskUserBackend(questions));
        setBrowserPreviewBackend(agent, createOsBrowserPreviewBackend());

        try {
          const result = await chat({
            agent,
            config,
            manager,
            registry,
            sessionId: currentSessionId,
            prompt: currentPrompt,
            approvals,
            questions,
            steering,
            program: program.name(),
          });
          if (result.nextAction === "configure") {
            const { configure } = await import("../configure/index.js");
            await configure();
            config.reload();
            currentPrompt = undefined;
            // The config flow restored the chat screen on exit; clear it so the
            // re-bootstrapped session (which picks up any config changes) renders
            // cleanly instead of stacking below the restored frame.
            process.stdout.write("\x1b[2J\x1b[3J\x1b[H");
            continue;
          }
          if (result.nextAction === "new") {
            config.sessionEffort = undefined;
            currentSessionId = crypto.randomUUID();
            currentPrompt = undefined;
            currentYolo = isYoloEnabled(agent);
            currentMode = getModeState(agent).mode;
            continue;
          }
          if (result.nextAction === "resume" && result.resumeSessionId) {
            config.sessionEffort = undefined;
            currentSessionId = result.resumeSessionId;
            currentPrompt = undefined;
            currentYolo = isYoloEnabled(agent);
            currentMode = getModeState(agent).mode;
            continue;
          }
          break;
        } finally {
          await closeAgentSession(agent);
          try {
            await manager.disconnect();
          } catch {}
        }
      }
      finalizeExit(0);
    },
  );
}
