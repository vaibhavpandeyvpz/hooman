import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type OrgPreset = "engineering" | "ops" | "full";

export type InitOrgOptions = {
  targetDir: string;
  orgName: string;
  preset?: OrgPreset;
  overwrite?: boolean;
};

export type InitOrgResult = {
  createdFiles: string[];
  detectedRepos: string[];
};

function writeIfMissing(
  filePath: string,
  content: string,
  overwrite: boolean,
  created: string[],
): void {
  if (!overwrite && existsSync(filePath)) {
    return;
  }
  mkdirSync(join(filePath, ".."), { recursive: true });
  writeFileSync(filePath, content, "utf8");
  created.push(filePath);
}

function detectChildGitRepos(targetDir: string): string[] {
  const repos: string[] = [];
  for (const entry of readdirSync(targetDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) {
      continue;
    }
    if (existsSync(join(targetDir, entry.name, ".git"))) {
      repos.push(entry.name);
    }
  }
  return repos.sort((a, b) => a.localeCompare(b));
}

/**
 * Universal organization/enterprise workspace bootstrapper (`hooman init-org`).
 * Scaffolds baseline non-bypassable policy, hook templates, people/topic org
 * directories, shared PR review lessons, and auto-detected multi-repo routing.
 */
export function initOrgWorkspace(options: InitOrgOptions): InitOrgResult {
  const root = resolve(options.targetDir);
  const hoomanDir = join(root, ".hooman");
  const orgDir = join(hoomanDir, "org");
  const workflowsDir = join(hoomanDir, "workflows");
  const profilesDir = join(hoomanDir, "profiles");
  const overwrite = options.overwrite ?? false;
  const preset = options.preset ?? "full";
  const createdFiles: string[] = [];

  mkdirSync(hoomanDir, { recursive: true });

  writeIfMissing(
    join(hoomanDir, "policy.json"),
    `${JSON.stringify(
      {
        deny: [
          {
            tool: "shell",
            pattern: "*rm -rf /*",
            reason: "Blocked destructive root filesystem removal.",
          },
        ],
        requireApproval: [
          { tool: "shell", pattern: "git push*" },
          { tool: "mcp:*", pattern: "*delete*" },
        ],
        secretScan: { enabled: true, blockOnMatch: true },
      },
      null,
      2,
    )}\n`,
    overwrite,
    createdFiles,
  );

  writeIfMissing(
    join(hoomanDir, "hooks.json"),
    `${JSON.stringify(
      {
        PreToolUse: [],
        PostToolUse: [],
        Stop: [],
        SessionStart: [],
        PreCompact: [],
      },
      null,
      2,
    )}\n`,
    overwrite,
    createdFiles,
  );

  writeIfMissing(
    join(orgDir, "people.json"),
    `${JSON.stringify(
      {
        members: [
          {
            id: "owner",
            name: `${options.orgName} Owner`,
            role: "owner",
            channelIds: [],
            scopes: ["engineering", "ops", "finance", "customer", "admin"],
            canApprove: true,
          },
        ],
      },
      null,
      2,
    )}\n`,
    overwrite,
    createdFiles,
  );

  writeIfMissing(
    join(orgDir, "topics.json"),
    `${JSON.stringify(
      {
        topics: [
          {
            id: "financials",
            name: "Financials & Billing",
            owners: ["owner"],
            requiredScopes: ["finance"],
          },
          {
            id: "customer-data",
            name: "Customer Records",
            owners: ["owner"],
            requiredScopes: ["customer"],
          },
        ],
      },
      null,
      2,
    )}\n`,
    overwrite,
    createdFiles,
  );

  if (preset === "ops" || preset === "full") {
    writeIfMissing(
      join(workflowsDir, "weekly-ops-brief.yaml"),
      `name: weekly-ops-brief
description: Grounded read-only executive briefing saved as a durable artifact
steps:
  - id: brief
    type: agent
    mode: report-only
    prompt: |
      Use knowledge_search and read-only tools to produce a weekly briefing for ${options.orgName}.
      Include ## Summary, ## Decisions, ## Follow-ups, ## People, ## Projects, and ## Suggested next steps.
  - id: save
    type: artifact
    artifactType: briefing
    title: "${options.orgName} Weekly Ops Brief"
    content: "\${step.brief.output}"
`,
      overwrite,
      createdFiles,
    );

    writeIfMissing(
      join(profilesDir, "ops-lead.json"),
      `${JSON.stringify(
        {
          id: "ops-lead",
          name: `${options.orgName} Ops Assistant`,
          mode: "report-only",
          isolation: "none",
          dailyBudgetUsd: 10,
          channelPolicy: {
            allowDm: false,
            allowedChannels: [],
            failClosed: true,
            redirectMessage:
              "Please tag me in an approved public channel so the whole team learns together.",
          },
        },
        null,
        2,
      )}\n`,
      overwrite,
      createdFiles,
    );
  }

  if (preset === "engineering" || preset === "full") {
    writeIfMissing(
      join(root, "PR_REVIEW_LESSONS.md"),
      `# PR Review Lessons (${options.orgName})

Add one concise, general rule whenever a bug, review comment, or incident teaches a lesson that should never repeat.

- Verify typecheck, tests, and build locally before opening a PR.
- Keep internal services bound to \`127.0.0.1\` unless explicitly exposed.
- Never commit secrets or placeholder credentials; use environment variables.
`,
      overwrite,
      createdFiles,
    );
  }

  writeIfMissing(
    join(root, "AGENTS.md"),
    `# ${options.orgName} — Agent Operating Guide

- Follow \`.hooman/policy.json\` and \`PR_REVIEW_LESSONS.md\`.
- In \`report-only\` or \`review\` mode, cite only verified sources from the codebase, MCP tools, or \`knowledge_search\`.
- Run \`/compound\` after complex fixes or repeated corrections to turn learnings into permanent harness rules.
`,
    overwrite,
    createdFiles,
  );

  const detectedRepos = detectChildGitRepos(root);
  if (detectedRepos.length > 1) {
    writeIfMissing(
      join(hoomanDir, "workspace.json"),
      `${JSON.stringify(
        {
          name: `${options.orgName} Workspace`,
          repos: detectedRepos.map((repo) => ({
            name: repo,
            path: repo,
            role: `Repository ${repo}`,
          })),
          rules: [
            "Identify the target child repository before editing files.",
            "Run git, test, and build commands inside the target child repository.",
          ],
        },
        null,
        2,
      )}\n`,
      overwrite,
      createdFiles,
    );
  }

  return { createdFiles, detectedRepos };
}
