import { homedir } from "os";
import { join } from "path";
import { getCwd } from "./cwd-context.js";
import { currentProjectRoot, projectPath } from "./project-registry.js";

export const windowsSystemPath = (...parts: string[]) =>
  join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...parts);

export const APP_FOLDER = ".hooman";
const HOOMAN_HOME_ENV = "HOOMAN_HOME";

export const allowlistJsonPath = (cwd: string = getCwd()) =>
  join(currentProjectRoot(cwd), APP_FOLDER, "allowlist.json");

// Per-project storage: scoped to the current working directory's project via a
// UUID registry (see ./project-registry.ts), so sessions, memory, attachments,
// and plans do not bleed across unrelated projects.
export const attachmentsPath = () => join(projectPath(), "attachments");

export const basePath = () => {
  const override = process.env[HOOMAN_HOME_ENV]?.trim();
  if (override) {
    return override;
  }

  return join(homedir(), APP_FOLDER);
};

export const binPath = () => join(basePath(), "bin");

export const cachePath = () => join(basePath(), "cache");

export const configJsonPath = () => join(basePath(), "config.json");

/** Workspace-local design artifacts: `<cwd>/.hooman/design/<slug>/`. */
export const designArtifactsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "design");

export const instructionsMdPath = () => join(basePath(), "instructions.md");

export const localSkillsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "skills");

export const mcpJsonPath = () => join(basePath(), "mcp.json");

export const mcpOauthJsonPath = () => join(basePath(), "mcp-oauth.json");

export const memoryPath = () => join(projectPath(), "memory");

export const offloadedContentPath = (cwd?: string) =>
  join(projectPath(cwd), "offloaded-content");

export const plansPath = () => join(projectPath(), "plans");

export const ripgrepPath = () =>
  join(binPath(), process.platform === "win32" ? "rg.exe" : "rg");

export const sessionsPath = (cwd?: string) =>
  join(projectPath(cwd), "sessions");

export const skillsPath = () => join(basePath(), "skills");
