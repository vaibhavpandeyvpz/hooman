import type { LocalAgent } from "@strands-agents/sdk";
import { getAgentSkills } from "./plugin.js";

export type SkillCommand = {
  name: string;
  description: string;
};

/** Slash-command names a skill can claim (first char alnum, then `-`/`_`). */
const COMMAND_NAME = /^[a-z0-9][a-z0-9_-]*$/;

/** First line of a skill description, trimmed for one-line menus. */
function summarize(description: string): string {
  return description.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
}

/**
 * Skills exposed as `/name` slash commands: deduped by (case-insensitive)
 * name, sorted alphabetically, and never shadowing a `reserved` built-in
 * command such as `/compact` or `/init`.
 */
export async function listSkillCommands(
  agent: LocalAgent,
  reserved: Iterable<string>,
): Promise<SkillCommand[]> {
  const taken = new Set([...reserved].map((name) => name.toLowerCase()));
  const commands = new Map<string, SkillCommand>();
  for (const skill of await getAgentSkills(agent)) {
    const name = skill.name.trim().toLowerCase();
    if (!COMMAND_NAME.test(name) || taken.has(name)) {
      continue;
    }
    commands.set(name, { name, description: summarize(skill.description) });
  }
  return [...commands.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Prompt that runs skill `name`, passing any text typed after the command. */
export function skillCommandPrompt(name: string, args: string): string {
  const run = `Run the "${name}" skill: activate it with the \`skills\` tool (skill_name: "${name}") and follow its instructions.`;
  const input = args.trim();
  return input ? `${run}\n\nInput:\n${input}` : run;
}
