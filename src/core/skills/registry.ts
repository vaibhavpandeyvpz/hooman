import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { readFile, rm, readdir, mkdir } from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { parseSkillFrontmatter } from "./metadata.js";

const execFileAsync = promisify(execFile);

/** Vercel `skills` CLI package; uses latest every time. */
const SKILLS_CLI = "skills@latest";
/** Agent target for `skills add/list` — OpenClaw layout → `./skills/`. */
const SKILLS_AGENT = "openclaw";
const SKILLS_API_URL = "https://skills.sh";
// Windows Node cannot execFile a .cmd shim. Invoke npx directly or via Node,
// keeping user-supplied sources out of a command shell.
function skillsLauncher() {
  if (process.platform !== "win32") return { bin: "npx", args: [] as string[] };
  for (const folder of [
    dirname(process.execPath),
    ...(process.env.PATH ?? "").split(delimiter),
  ]) {
    if (!isAbsolute(folder)) continue;
    const exe = join(folder, "npx.exe");
    if (existsSync(exe)) return { bin: exe, args: [] as string[] };
    const js = join(folder, "node_modules", "npm", "bin", "npx-cli.js");
    if (existsSync(js))
      return {
        bin: existsSync(join(folder, "node.exe"))
          ? join(folder, "node.exe")
          : "node.exe",
        args: [js],
      };
  }
  throw new Error("Install Node.js with npm to manage skills.");
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;

function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, "");
}

export type SkillListEntry = {
  /** Display title (skill `name` from SKILL.md) */
  name: string;
  /** Full description read using gray-matter */
  description?: string;
  /** Absolute path to the installed SKILL.md. */
  path: string;
};

export interface SkillSearchResult {
  name: string;
  description?: string;
  slug: string;
  source: string;
  installs: number;
}

async function runNpxSkills(
  args: string[],
  options: { cwd?: string; timeout?: number } = {},
): Promise<{ stdout: string; stderr: string }> {
  const { cwd, timeout = 300_000 } = options;
  const launcher = skillsLauncher();
  if (cwd) await mkdir(cwd, { recursive: true });
  return execFileAsync(
    launcher.bin,
    [...launcher.args, "--yes", SKILLS_CLI, ...args],
    {
      windowsHide: true,
      cwd,
      maxBuffer: 20 * 1024 * 1024,
      timeout,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    },
  );
}

/**
 * List skills locally. Install and delete skills via the Vercel [`skills` CLI](https://github.com/vercel-labs/skills)
 * (`npx skills`), using OpenClaw scope (`./skills/`).
 */
export class Registry {
  private readonly cwd: string;

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  async list(): Promise<SkillListEntry[]> {
    const root = join(this.cwd, "skills");
    const folders = await readdir(root, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    const entries: SkillListEntry[] = [];
    for (const folder of folders) {
      if (!folder.isDirectory() && !folder.isSymbolicLink()) continue;
      const path = join(root, folder.name, "SKILL.md");
      try {
        const raw = await readFile(path, "utf8");
        entries.push({ ...parseSkillFrontmatter(raw, folder.name), path });
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== "ENOENT" &&
          (error as NodeJS.ErrnoException).code !== "ENOTDIR"
        )
          throw error;
      }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * `skills add <source> -y -a openclaw --copy` — supports owner/repo, Git URLs with tree paths, local paths, etc.
   */
  async install(source: string): Promise<void> {
    const raw = source.trim();
    if (!raw || raw.startsWith("-")) {
      throw new Error(
        "Enter a skill source (e.g. owner/repo or a GitHub URL).",
      );
    }
    try {
      await runNpxSkills(["add", raw, "-y", "-a", SKILLS_AGENT, "--copy"], {
        cwd: this.cwd,
        timeout: 600_000,
      });
    } catch (e) {
      const err = e as { stderr?: string; stdout?: string; message?: string };
      const detail = stripAnsi(
        err.stderr || err.stdout || err.message || String(e),
      );
      throw new Error(`skills add failed:\n${detail}`);
    }
  }

  /**
   * Remove by on-disk folder name under the installation directory.
   *
   * We do **not** pass `--agent` so removal matches the CLI’s universal layout behavior.
   */
  async delete(folder: string): Promise<void> {
    const safe = folder.trim();
    if (
      !safe ||
      safe === "." ||
      safe.startsWith("-") ||
      /[\\/]/.test(safe) ||
      safe.includes("..")
    ) {
      throw new Error("Invalid skill name.");
    }
    try {
      await runNpxSkills(["remove", safe, "-y"], { cwd: this.cwd });
    } catch (e) {
      const err = e as { stderr?: string; stdout?: string; message?: string };
      const detail = stripAnsi(
        err.stderr || err.stdout || err.message || String(e),
      );
      throw new Error(`skills remove failed:\n${detail}`);
    }

    await rm(join(this.cwd, "skills", safe), {
      recursive: true,
      force: true,
    });
  }

  /** Search responses usually omit the description. Load only the selected page. */
  async describe(result: SkillSearchResult): Promise<string> {
    if (result.description) return result.description;
    const id = result.slug.slice(result.slug.lastIndexOf("@") + 1);
    const parts = [...result.source.split("/"), id];
    if (parts.some((part) => !part || part === "." || part === ".."))
      throw new Error("Invalid catalog entry.");
    try {
      const url =
        SKILLS_API_URL + "/" + parts.map(encodeURIComponent).join("/");
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const { load } = await import("cheerio/slim");
      const page = load(await response.text());
      return (
        page('meta[name="description"]').attr("content")?.trim() ||
        "No description provided."
      );
    } catch {
      throw new Error("Could not load the skill description. Try again.");
    }
  }

  /**
   * Search the public catalog at skills.sh (same API as the `skills` CLI `find` command).
   */
  async search(query: string): Promise<SkillSearchResult[]> {
    const q = query.trim();
    if (!q) {
      throw new Error("Enter a search term for the skills catalog.");
    }
    if (q.length < 2) {
      throw new Error("Use at least 2 characters to search.");
    }
    try {
      const url = `${SKILLS_API_URL}/api/search?q=${encodeURIComponent(q)}&limit=10`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        throw new Error("Catalog unavailable");
      }
      const data = (await res.json()) as {
        skills: Array<{
          skillId: string;
          description?: string;
          name: string;
          installs: number;
          source: string;
        }>;
      };

      if (!Array.isArray(data.skills)) {
        throw new Error("Skills search did not return .skills[] in response");
      }

      return data.skills
        .map((skill) => ({
          name: skill.name,
          description:
            typeof skill.description === "string"
              ? skill.description.trim() || undefined
              : undefined,
          slug: `${skill.source.trim()}@${skill.skillId.trim()}`,
          source: skill.source || "",
          installs: skill.installs,
        }))
        .sort((a, b) => (b.installs || 0) - (a.installs || 0));
    } catch {
      throw new Error(
        "Could not search the skills catalog. Check your connection and try again.",
      );
    }
  }
}

export function create(cwd: string) {
  return new Registry(cwd);
}
