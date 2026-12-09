import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { JSONValue, LocalAgent } from "@strands-agents/sdk";
import {
  AgentSkills,
  type SkillSource,
} from "@strands-agents/sdk/vended-plugins/skills";
import { getCwd } from "../utils/cwd-context.js";
import { localSkillsPath, skillsPath } from "../utils/paths.js";

export const AGENT_SKILLS_STATE_KEY = "hooman.agentSkills";

export const DEFAULT_PROJECT_SKILL_PATHS = [
  ".cursor/skills",
  ".claude/skills",
  ".agents/skills",
  ".hooman/skills",
] as const;

export function builtInSkillsPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "./built-in");
}

export type SkillSourceOptions = {
  cwd?: string;
  projectSkillPaths?: readonly string[];
};

export function createAgentSkillSources(
  options: SkillSourceOptions = {},
): SkillSource[] {
  const cwd = options.cwd ?? getCwd();
  const seen = new Set<string>();
  const sources: SkillSource[] = [];

  const pushIfExists = (candidate: string) => {
    const resolved = resolve(candidate);
    if (seen.has(resolved) || !existsSync(resolved)) {
      return;
    }
    seen.add(resolved);
    sources.push(resolved);
  };

  pushIfExists(builtInSkillsPath());
  pushIfExists(skillsPath());

  const projectDirs = options.projectSkillPaths ?? DEFAULT_PROJECT_SKILL_PATHS;
  for (const relOrAbs of projectDirs) {
    const trimmed = relOrAbs.trim();
    if (!trimmed) {
      continue;
    }
    const target = isAbsolute(trimmed) ? trimmed : join(cwd, trimmed);
    pushIfExists(target);
  }

  // Always ensure `.hooman/skills` has highest precedence if present.
  pushIfExists(localSkillsPath(cwd));

  return sources;
}

export function createAgentSkillsPlugin(
  options: SkillSourceOptions = {},
): AgentSkills {
  return new AgentSkills({
    skills: createAgentSkillSources(options),
    stateKey: AGENT_SKILLS_STATE_KEY,
  });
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
