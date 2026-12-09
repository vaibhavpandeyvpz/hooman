import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildDockerSandboxArgs,
  WorktreeManager,
} from "../src/core/isolation/index.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("git worktree & container sandbox isolation", () => {
  it("creates, diffs, lists, and cleans up an ephemeral git worktree", async () => {
    const repo = mkdtempSync(join(tmpdir(), "hooman-wt-"));
    tempDirs.push(repo);

    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: repo,
    });
    execFileSync("git", ["config", "user.name", "Test User"], { cwd: repo });
    writeFileSync(join(repo, "README.md"), "hello\n");
    execFileSync("git", ["add", "."], { cwd: repo });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo });

    const manager = new WorktreeManager();
    const wt = await manager.createWorktree({
      repoDir: repo,
      slug: "fix-auth",
    });
    expect(wt.branch).toMatch(/^hooman\/fix-auth-/);
    expect(manager.listWorktrees(repo)).toHaveLength(1);

    writeFileSync(join(wt.path, "README.md"), "hello isolated\n");
    const diff = await manager.diffWorktree(wt.path);
    expect(diff.changedFiles).toContain("README.md");
    expect(diff.patch).toContain("hello isolated");

    await manager.removeWorktree(repo, wt.path, {
      branch: wt.branch,
      deleteBranch: true,
    });
    expect(manager.listWorktrees(repo)).toHaveLength(0);
  });

  it("builds hardened Docker sandbox args with network & resource caps", () => {
    const args = buildDockerSandboxArgs({
      workspaceDir: "/tmp/project",
      readOnlyWorkspace: true,
      network: "none",
      cpus: 4,
      memoryMb: 4096,
      commandArgs: ["exec", "Review repo"],
    });

    expect(args).toContain("--network=none");
    expect(args).toContain("--cpus=4");
    expect(args).toContain("--memory=4096m");
    expect(args).toContain("--security-opt=no-new-privileges");
    expect(args.some((a) => a.endsWith(":/workspace:ro"))).toBe(true);
    expect(args.slice(-2)).toEqual(["exec", "Review repo"]);
  });
});
