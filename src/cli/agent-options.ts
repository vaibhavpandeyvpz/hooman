import { type Command, Option, InvalidArgumentError } from "commander";
import { formatModeNames, getModeIds } from "../core/modes/index.js";
import {
  parseReasoningEffortArg,
  REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_OFF,
} from "../core/utils/reasoning-effort.js";
import type { SessionConfig } from "../core/session-config.js";
import { latestCliSession } from "../core/sessions/list-cli-sessions.js";

function cliSessionIdOption(): Option {
  return new Option("-s, --session <id>", "Session ID to use.");
}

function cliContinueOption(): Option {
  return new Option(
    "-C, --continue",
    "Resume the latest session in the current project.",
  );
}

function cliSessionModeOption(): Option {
  return new Option(
    "-m, --mode <mode>",
    `Session mode: ${formatModeNames()}. Agent is the full tool surface; ask is read-oriented; plan is the plan-file workflow; design is HTML artifacts under .hooman/design.`,
  )
    .choices(getModeIds())
    .default("agent");
}

function cliEffortOption(): Option {
  return new Option(
    "--effort <level>",
    "Reasoning effort for this run only (default: off).",
  ).choices([...REASONING_EFFORT_LEVELS, REASONING_EFFORT_OFF]);
}

function cliModelOption(): Option {
  return new Option(
    "--model <name>",
    "Named LLM from config.json to use for this run.",
  );
}

function cliYoloOption(kind: "interactive" | "daemon"): Option {
  const description =
    kind === "daemon"
      ? "Allow all tools without remote approval or prompts."
      : "Allow all tools without prompting for approval.";
  return new Option("--yolo", description);
}

/** Attach the shared agent-bootstrap flags used by exec, chat, and daemon. */
export function addCliAgentBootstrapOptions(
  command: Command,
  kind: "interactive" | "daemon",
): Command {
  command.addOption(cliSessionIdOption());
  if (kind === "interactive") command.addOption(cliContinueOption());
  return command
    .addOption(cliSessionModeOption())
    .addOption(cliEffortOption())
    .addOption(cliModelOption())
    .addOption(
      new Option(
        "--goal <text>",
        kind === "daemon"
          ? "Apply an LLM-judged goal to each channel request."
          : "Run the initial task with an LLM-judged goal.",
      ).argParser((text) => {
        if (!text.trim()) throw new InvalidArgumentError("Supply a goal.");
        return text.trim();
      }),
    )
    .addOption(cliYoloOption(kind));
}

/** Shared flags on commands that bootstrap an agent (exec, chat, daemon). */
export type CliAgentBootstrapFlags = {
  mode: string;
  session?: string;
  continue?: boolean;
  effort?: string;
  model?: string;
  goal?: string;
  yolo?: boolean;
};

export async function resolveCliSessionId(
  options: Pick<CliAgentBootstrapFlags, "session" | "continue">,
): Promise<string | undefined> {
  const pinned = options.session?.trim();
  if (pinned) {
    return pinned;
  }
  if (options.continue) {
    return (await latestCliSession())?.sessionId;
  }
  return undefined;
}

/** Model selection may persist. Effort belongs only to this run. */
export function applyCliModelAndEffort(
  config: SessionConfig,
  options: Pick<CliAgentBootstrapFlags, "model" | "effort">,
): void {
  const modelName = options.model?.trim();
  if (modelName) {
    const match = config.llms.find((entry) => entry.name === modelName);
    if (!match) {
      const available = config.llms.map((entry) => entry.name).join(", ");
      throw new Error(
        `Unknown model "${modelName}". Configured models: ${available || "(none)"}.`,
      );
    }
    config.update({
      llms: config.llms.map((entry) => ({
        ...entry,
        default: entry.name === match.name,
      })),
    });
    config.persistToDisk((base) =>
      base.llms.some((entry) => entry.name === match.name)
        ? {
            llms: base.llms.map((entry) => ({
              ...entry,
              default: entry.name === match.name,
            })),
          }
        : null,
    );
  }

  if (options.effort !== undefined)
    config.sessionEffort = cliReasoningEffort(options.effort);
}

export function cliReasoningEffort(effort?: string) {
  if (effort === undefined) return undefined;
  const parsed = parseReasoningEffortArg(effort);
  if (!parsed) {
    throw new Error(
      `Unknown reasoning effort "${effort}". Use off, minimal, low, medium, or high.`,
    );
  }
  return parsed.value;
}
