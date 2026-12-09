import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type WorktreeInfo = {
  id: string;
  branch: string;
  path: string;
  repoDir: string;
  createdAt: string;
};

export type WorktreeDiff = {
  changedFiles: string[];
  stat: string;
  patch: string;
};

function slugify(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "task"
  );
}

async function git(
  cwd: string,
  args: readonly string[],
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync("git", [...args], {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
}

/**
 * Manages ephemeral `.hooman/worktrees/<slug>-<id>` isolated Git worktrees so
 * parallel coding agents, daemon turns, or `hooman exec --worktree` runs never
 * collide on the user's primary working directory.
 */
export class WorktreeManager {
  public async createWorktree(options: {
    repoDir: string;
    slug: string;
    baseRef?: string;
  }): Promise<WorktreeInfo> {
    const repoDir = resolve(options.repoDir);
    const shortId = randomUUID().slice(0, 8);
    const id = `${slugify(options.slug)}-${shortId}`;
    const branch = `hooman/${id}`;
    const worktreesRoot = join(repoDir, ".hooman", "worktrees");
    const worktreePath = join(worktreesRoot, id);

    mkdirSync(worktreesRoot, { recursive: true });
    const baseRef = options.baseRef?.trim() || "HEAD";
    await git(repoDir, [
      "worktree",
      "add",
      "-b",
      branch,
      worktreePath,
      baseRef,
    ]);

    return {
      id,
      branch,
      path: worktreePath,
      repoDir,
      createdAt: new Date().toISOString(),
    };
  }

  public async diffWorktree(worktreePath: string): Promise<WorktreeDiff> {
    const resolved = resolve(worktreePath);
    const [statusOut, statOut, patchOut] = await Promise.all([
      git(resolved, ["status", "--porcelain"]),
      git(resolved, ["diff", "--stat", "HEAD"]),
      git(resolved, ["diff", "HEAD"]),
    ]);
    const changedFiles = statusOut.stdout
      .split(/\r?\n/)
      .filter((line) => line.length > 3)
      .map((line) => line.slice(3).trim())
      .filter(Boolean);
    return {
      changedFiles,
      stat: statOut.stdout.trim(),
      patch: patchOut.stdout.trim(),
    };
  }

  public async removeWorktree(
    repoDir: string,
    worktreePath: string,
    options?: { branch?: string; deleteBranch?: boolean },
  ): Promise<void> {
    const resolvedRepo = resolve(repoDir);
    const resolvedWorktree = resolve(worktreePath);
    try {
      await git(resolvedRepo, [
        "worktree",
        "remove",
        "--force",
        resolvedWorktree,
      ]);
    } catch {
      if (existsSync(resolvedWorktree)) {
        rmSync(resolvedWorktree, { recursive: true, force: true });
      }
      await git(resolvedRepo, ["worktree", "prune"]).catch(() => {});
    }

    if (options?.deleteBranch && options.branch) {
      await git(resolvedRepo, ["branch", "-D", options.branch]).catch(() => {});
    }
  }

  public listWorktrees(repoDir: string): string[] {
    const root = join(resolve(repoDir), ".hooman", "worktrees");
    if (!existsSync(root)) {
      return [];
    }
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(root, entry.name));
  }

  public async pruneExpiredWorktrees(
    repoDir: string,
    maxAgeMs: number,
  ): Promise<string[]> {
    const now = Date.now();
    const removed: string[] = [];
    for (const wtPath of this.listWorktrees(repoDir)) {
      try {
        const st = statSync(wtPath);
        if (now - st.mtimeMs >= maxAgeMs) {
          await this.removeWorktree(repoDir, wtPath);
          removed.push(wtPath);
        }
      } catch {
        continue;
      }
    }
    return removed;
  }
}
