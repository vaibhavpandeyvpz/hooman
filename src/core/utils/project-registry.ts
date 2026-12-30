import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { lockSync } from "proper-lockfile";
import { getCwd } from "./cwd-context.js";
import { findGitRoot } from "./discover-files.js";
import { basePath } from "./paths.js";

const REGISTRY_FILENAME = "projects.json";
const PROJECTS_DIR = "projects";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Omitted until the user decides. Explicit false suppresses future prompts.
type ProjectEntry = { id: string; trusted?: boolean };
type RegistryData = { projects: Record<string, ProjectEntry> };

/** Container for all per-project storage: `<home>/projects`. */
export const projectsPath = () => join(basePath(), PROJECTS_DIR);

/** Path to the project id registry file: `<home>/projects.json`. */
export const projectRegistryPath = () => join(basePath(), REGISTRY_FILENAME);

/**
 * Absolute project root for a working directory. Anchored on the nearest git
 * root (falling back to the cwd when outside a repo), matching how config/mcp
 * overlays are discovered.
 */
export function currentProjectRoot(cwd: string = getCwd()): string {
  // Use the same physical checkout for hooks, the CLI and editor workspaces.
  try {
    return findGitRoot(realpathSync(cwd));
  } catch {
    return resolve(findGitRoot(cwd));
  }
}

let cache: { path: string; data: RegistryData } | undefined;

function readRegistry() {
  const projects: Record<string, ProjectEntry> = {};
  let upgrade = false;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(projectRegistryPath(), "utf8")).projects;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { projects, upgrade };
    throw error;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Invalid projects.json registry");
  for (const [root, entry] of Object.entries(raw)) {
    if (!isAbsolute(root)) continue;
    // Preserve storage IDs when converting the UUID-only registry on first use.
    if (typeof entry === "string" && UUID_RE.test(entry)) {
      upgrade = true;
      projects[root] = { id: entry };
    } else if (
      entry &&
      typeof entry === "object" &&
      "id" in entry &&
      typeof entry.id === "string" &&
      UUID_RE.test(entry.id)
    ) {
      projects[root] = {
        id: entry.id,
        trusted:
          "trusted" in entry && typeof entry.trusted === "boolean"
            ? entry.trusted
            : undefined,
      };
    }
  }
  return { projects, upgrade };
}

// Trust can be revoked while Hooman is open. Never use the UUID cache here.
export function projectTrust(cwd: string = getCwd()) {
  const root = currentProjectRoot(cwd);
  try {
    return { root, trusted: readRegistry().projects[root]?.trusted };
  } catch {
    return { root, trusted: false };
  }
}

// An editor's workspace decision is authoritative, including an empty list.
export function isProjectTrusted(
  cwd: string = getCwd(),
  workspaceRoots?: readonly string[],
): boolean {
  if (workspaceRoots === undefined) return projectTrust(cwd).trusted === true;
  const root = currentProjectRoot(cwd);
  return workspaceRoots.some((folder) => {
    const path = relative(folder, root);
    return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
  });
}

function saveRegistry(data: RegistryData): void {
  const target = projectRegistryPath();
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(
    tmp,
    `${JSON.stringify({ projects: data.projects }, null, 2)}\n`,
    "utf8",
  );
  renameSync(tmp, target);
  cache = { path: target, data };
}

// Re-read under the same lock for UUID creation and trust changes so a
// concurrently opened project cannot silently undo a revocation.
function updateProject(root: string, trusted?: boolean): ProjectEntry {
  mkdirSync(basePath(), { recursive: true });
  const path = projectRegistryPath();
  const release = lockSync(path, { realpath: false });
  try {
    const data = readRegistry();
    const previous = data.projects[root];
    if (
      previous &&
      !data.upgrade &&
      (trusted === undefined || trusted === previous.trusted)
    ) {
      cache = { path, data };
      return previous;
    }
    const entry = {
      id: previous?.id ?? randomUUID(),
      trusted: trusted ?? previous?.trusted,
    };
    data.projects[root] = entry;
    saveRegistry(data);
    return entry;
  } finally {
    release();
  }
}

export function setProjectTrust(
  trusted: boolean,
  cwd: string = getCwd(),
  expectedRoot?: string,
) {
  if (typeof trusted !== "boolean")
    throw Error("Expected a project trust boolean.");
  const root = findGitRoot(realpathSync(cwd));
  if (expectedRoot !== undefined && root !== expectedRoot)
    throw Error("The project changed. Refresh settings and try again.");
  updateProject(root, trusted);
  return { root, trusted };
}

/** Stable UUID for the current project, minted and persisted on first use. */
export function projectId(cwd: string = getCwd()): string {
  const key = currentProjectRoot(cwd);
  const path = projectRegistryPath();
  const existing = cache?.path === path ? cache.data.projects[key] : undefined;
  if (existing) return existing.id;

  const data = readRegistry();
  const project = data.projects[key];
  if (project && !data.upgrade) {
    cache = { path, data };
    return project.id;
  }
  return updateProject(key).id;
}

/** Per-project storage directory: `<home>/projects/<uuid>`. */
export function projectPath(cwd: string = getCwd()): string {
  return join(projectsPath(), projectId(cwd));
}

/** Test seam: drop the in-memory registry cache. */
export function resetProjectRegistryCache(): void {
  cache = undefined;
}
