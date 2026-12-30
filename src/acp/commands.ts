import type { AvailableCommand } from "@agentclientprotocol/sdk";
import type { SkillCommand } from "../core/skills/index.js";
import { GOAL_COMMAND } from "../core/prompts/goal.js";

export type ParsedSlashCommand = { name: string; args: string };

/**
 * Built-in slash commands Hooman advertises over ACP. Mode/model/effort/yolo
 * are intentionally omitted: ACP-aware clients (like the VS Code webview)
 * expose those as session config options (`session/setConfigOption`) with
 * proper pickers instead, so they don't need a text-command surface too.
 * UI-only ones (`/config`, `/new`, `/sessions`) are also omitted because the
 * ACP client owns that UX. Skills are appended per session (see
 * {@link acpSlashCommands}).
 *
 * See https://agentclientprotocol.com/protocol/v1/slash-commands
 */
export const ACP_SLASH_COMMANDS: readonly AvailableCommand[] = [
  { ...GOAL_COMMAND, input: { hint: "desired outcome" } },
  {
    name: "compact",
    description: "Compact conversation history now.",
  },
  {
    name: "init",
    description: "Generate or refresh AGENTS.md for this project.",
    input: { hint: "optional extra guidance" },
  },
];

/** Built-in command names; skills can never claim these. */
export const ACP_RESERVED_COMMAND_NAMES: ReadonlySet<string> = new Set(
  ACP_SLASH_COMMANDS.map((cmd) => cmd.name),
);

/** Built-ins first, then the session's skills (already deduped and sorted). */
export function acpSlashCommands(
  skills: readonly SkillCommand[],
): AvailableCommand[] {
  return [
    ...ACP_SLASH_COMMANDS,
    ...skills.map((skill) => ({
      name: skill.name,
      description: skill.description,
      input: { hint: "optional input for the skill" },
    })),
  ];
}

/**
 * Parse a leading `/command [args]` out of prompt text. Returns `null` unless
 * the text starts with a name in `known`.
 */
export function parseAcpSlashCommand(
  text: string,
  known: ReadonlySet<string>,
): ParsedSlashCommand | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("/")) {
    return null;
  }
  const match = /^\/([a-zA-Z0-9][\w-]*)(?:[ \t]+([\s\S]*))?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const name = match[1]!.toLowerCase();
  if (!known.has(name)) {
    return null;
  }
  return { name, args: (match[2] ?? "").trim() };
}

/** Coerce a yolo toggle argument to a boolean, or `undefined` if unrecognized. */
export function parseYoloToggle(raw: string): boolean | undefined {
  const t = raw.trim().toLowerCase();
  if (["on", "true", "1", "yes", "enable", "enabled"].includes(t)) {
    return true;
  }
  if (["off", "false", "0", "no", "disable", "disabled"].includes(t)) {
    return false;
  }
  return undefined;
}
