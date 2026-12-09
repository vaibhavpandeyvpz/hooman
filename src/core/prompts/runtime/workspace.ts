import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { localWorkspaceJsonPath } from "../../utils/paths.js";

export const WorkspaceRepoSchema = z.object({
  name: z.string().trim().min(1),
  path: z.string().trim().min(1),
  role: z.string().trim().min(1),
  defaultBranch: z.string().trim().min(1).optional(),
  verifyCommand: z.string().trim().min(1).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
});

export const WorkspaceMapSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1).optional(),
  repos: z.array(WorkspaceRepoSchema).min(1),
  rules: z.array(z.string().trim().min(1)).optional(),
});

export type WorkspaceRepo = z.infer<typeof WorkspaceRepoSchema>;
export type WorkspaceMap = z.infer<typeof WorkspaceMapSchema>;

export function loadWorkspaceMap(cwd?: string): WorkspaceMap | null {
  const filePath = localWorkspaceJsonPath(cwd);
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    const parsed = WorkspaceMapSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Renders `<cwd>/.hooman/workspace.json` into a concise system-prompt section
 * so multi-repo workspaces route edits, git operations, and verification
 * commands to the correct child repository.
 */
export function readWorkspaceRoutingInstructions(cwd?: string): string {
  const workspace = loadWorkspaceMap(cwd);
  if (!workspace) {
    return "";
  }

  const lines: string[] = [
    `## Workspace routing${workspace.name ? `: ${workspace.name}` : ""}`,
  ];
  if (workspace.description) {
    lines.push("", workspace.description);
  }
  lines.push(
    "",
    "This is a multi-repository workspace. Identify the target child repository before editing files, and run git/build/test commands inside that child repository.",
    "",
    "### Repositories",
  );

  for (const repo of workspace.repos) {
    const extras: string[] = [];
    if (repo.defaultBranch) {
      extras.push(`branch: \`${repo.defaultBranch}\``);
    }
    if (repo.verifyCommand) {
      extras.push(`verify: \`${repo.verifyCommand}\``);
    }
    if (repo.tags && repo.tags.length > 0) {
      extras.push(`tags: ${repo.tags.join(", ")}`);
    }
    const suffix = extras.length > 0 ? ` (${extras.join("; ")})` : "";
    lines.push(`- **${repo.name}** (\`${repo.path}\`): ${repo.role}${suffix}`);
  }

  if (workspace.rules && workspace.rules.length > 0) {
    lines.push("", "### Workspace rules");
    for (const rule of workspace.rules) {
      lines.push(`- ${rule}`);
    }
  }

  return lines.join("\n");
}
