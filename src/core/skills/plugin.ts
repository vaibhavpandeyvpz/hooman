import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { JSONValue, LocalAgent } from "@strands-agents/sdk";
import {
  AgentSkills,
  type Skill,
  type SkillSource,
} from "@strands-agents/sdk/vended-plugins/skills";
import { localSkillsPath, skillsPath } from "../utils/paths.js";

export const AGENT_SKILLS_STATE_KEY = "hooman.agentSkills";

const agentSkillsPlugins = new WeakMap<LocalAgent, AgentSkills>();

export function builtInSkillsPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "./built-in");
}

export function createAgentSkillSources(): SkillSource[] {
  const sources: SkillSource[] = [];
  const bundled = builtInSkillsPath();
  if (existsSync(bundled)) {
    sources.push(bundled);
  }

  const installed = skillsPath();
  if (existsSync(installed)) {
    sources.push(installed);
  }

  const local = localSkillsPath();
  if (existsSync(local)) {
    sources.push(local);
  }

  return sources;
}

export function createAgentSkillsPlugin(
  pluginSkills: readonly Skill[] = [],
  sessionSkills: readonly Skill[] = [],
): AgentSkills {
  return new AgentSkills({
    skills: [...pluginSkills, ...createAgentSkillSources(), ...sessionSkills],
    stateKey: AGENT_SKILLS_STATE_KEY,
  });
}

/** Remembers which {@link AgentSkills} plugin an agent was built with. */
export function registerAgentSkillsPlugin(
  agent: LocalAgent,
  plugin: AgentSkills,
): void {
  agentSkillsPlugins.set(agent, plugin);
}

/**
 * Skills loaded for `agent` (bundled, `~/.hooman/skills`, project
 * `.hooman/skills`; later sources override earlier ones by name).
 */
export async function getAgentSkills(
  agent: LocalAgent,
): Promise<readonly Skill[]> {
  return (await agentSkillsPlugins.get(agent)?.getAvailableSkills(agent)) ?? [];
}

export function clearAgentSkillsPromptInjectionState(agent: LocalAgent): void {
  const value = agent.appState.get(AGENT_SKILLS_STATE_KEY);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return;
  }

  const next = { ...value } as Record<string, JSONValue>;
  if (!Object.prototype.hasOwnProperty.call(next, "lastInjectedXml")) {
    return;
  }

  delete next.lastInjectedXml;
  agent.appState.set(AGENT_SKILLS_STATE_KEY, next);
}
