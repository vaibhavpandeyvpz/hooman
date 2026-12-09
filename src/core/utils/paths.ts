import { homedir } from "os";
import { join } from "path";
import { getCwd } from "./cwd-context.js";
import { projectPath } from "./project-registry.js";

export const APP_FOLDER = ".hooman";
const HOOMAN_HOME_ENV = "HOOMAN_HOME";

export const allowlistJsonPath = () => join(basePath(), "allowlist.json");

export const localAllowlistJsonPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "allowlist.json");

export const policyJsonPath = () => join(basePath(), "policy.json");

export const localPolicyJsonPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "policy.json");

export const managedPolicyJsonPath = () =>
  process.env.HOOMAN_POLICY_PATH?.trim() ||
  join(basePath(), "managed-policy.json");

export const hooksJsonPath = () => join(basePath(), "hooks.json");

export const localHooksJsonPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "hooks.json");

export const trustedHooksJsonPath = () =>
  join(basePath(), "trusted-hooks.json");

export const agentsPath = () => join(basePath(), "agents");

export const localAgentsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "agents");

export const localWorkspaceJsonPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "workspace.json");

export const knowledgeDbPath = (
  scope: "user" | "project" | "org" = "project",
  cwd: string = getCwd(),
) => {
  if (scope === "user") {
    return join(basePath(), "knowledge", "user.sqlite");
  }
  if (scope === "org") {
    return join(basePath(), "knowledge", "org.sqlite");
  }
  return join(cwd, APP_FOLDER, "knowledge", "project.sqlite");
};

export const localArtifactsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "artifacts");

export const localContextHandoffsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "context");

export const localWorkflowsPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "workflows");

export const localProfilesPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "profiles");

export const localOrgPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "org");

export const localPacksLockPath = (cwd: string = getCwd()) =>
  join(cwd, APP_FOLDER, "packs.lock.json");

export const ledgerDbPath = () => join(basePath(), "ledger.sqlite");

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

export const offloadedContentPath = () =>
  join(projectPath(), "offloaded-content");

export const plansPath = () => join(projectPath(), "plans");

export const ripgrepPath = () =>
  join(binPath(), process.platform === "win32" ? "rg.exe" : "rg");

export const sessionsPath = () => join(projectPath(), "sessions");

export const skillsPath = () => join(basePath(), "skills");
