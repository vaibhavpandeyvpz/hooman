import { type Command, Option } from "commander";
import { formatModeNames, getModeIds } from "../core/modes/index.js";
import {
  activeProviderName,
  parseReasoningEffortArg,
  REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_OFF,
  withReasoningEffort,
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
    "Reasoning effort for the active model provider.",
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
    .addOption(cliYoloOption(kind));
}

/** Shared flags on commands that bootstrap an agent (exec, chat, daemon). */
export type CliAgentBootstrapFlags = {
  mode: string;
  session?: string;
  continue?: boolean;
  effort?: string;
  model?: string;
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

/**
 * Apply `--model` / `--effort` to a session config before bootstrap. Model is
 * applied first so effort targets the selected provider. Matches chat `/model`
 * and `/effort` persistence rules (base-config entries only).
 */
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

  if (options.effort === undefined) {
    return;
  }
  const parsed = parseReasoningEffortArg(options.effort);
  if (!parsed) {
    throw new Error(
      `Unknown reasoning effort "${options.effort}". Use off, minimal, low, medium, or high.`,
    );
  }
  const providerName = activeProviderName(config);
  if (!providerName) {
    throw new Error("No active model provider to set reasoning effort on.");
  }
  config.update({
    providers: config.providers.map((entry) =>
      entry.name === providerName
        ? {
            ...entry,
            options: withReasoningEffort(entry.options, parsed.value),
          }
        : entry,
    ) as typeof config.providers,
  });
  config.persistToDisk((base) =>
    base.providers.some((entry) => entry.name === providerName)
      ? {
          providers: base.providers.map((entry) =>
            entry.name === providerName
              ? {
                  ...entry,
                  options: withReasoningEffort(entry.options, parsed.value),
                }
              : entry,
          ) as typeof base.providers,
        }
      : null,
  );
}
