import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAgentSkillSources } from "../src/core/skills/plugin.js";
import { readAgentInstructions } from "../src/core/prompts/runtime/agents.js";
import { readWorkspaceRoutingInstructions } from "../src/core/prompts/runtime/workspace.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("cross-agent skill interop & multi-repo workspace routing", () => {
  it("discovers .cursor/skills, .claude/skills, .agents/skills, and .hooman/skills in precedence order", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-skills-"));
    tempDirs.push(dir);

    const cursorSkills = join(dir, ".cursor", "skills");
    const claudeSkills = join(dir, ".claude", "skills");
    const agentsSkills = join(dir, ".agents", "skills");
    const hoomanSkills = join(dir, ".hooman", "skills");
    for (const p of [cursorSkills, claudeSkills, agentsSkills, hoomanSkills]) {
      mkdirSync(p, { recursive: true });
    }

    const sources = createAgentSkillSources({ cwd: dir }).map((s) =>
      typeof s === "string" ? resolve(s) : "",
    );

    const idxCursor = sources.indexOf(resolve(cursorSkills));
    const idxClaude = sources.indexOf(resolve(claudeSkills));
    const idxAgents = sources.indexOf(resolve(agentsSkills));
    const idxHooman = sources.indexOf(resolve(hoomanSkills));

    expect(idxCursor).toBeGreaterThan(-1);
    expect(idxClaude).toBeGreaterThan(idxCursor);
    expect(idxAgents).toBeGreaterThan(idxClaude);
    expect(idxHooman).toBeGreaterThan(idxAgents);
  });

  it("supports optional CLAUDE.md and .cursorrules instruction compatibility", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-compat-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, ".git"));
    writeFileSync(join(dir, "AGENTS.md"), "Primary AGENTS rule");
    writeFileSync(join(dir, "CLAUDE.md"), "Compat CLAUDE rule");
    writeFileSync(join(dir, ".cursorrules"), "Compat Cursor rule");

    const withoutCompat = readAgentInstructions(dir, {
      instructionCompat: false,
    });
    expect(withoutCompat).toContain("Primary AGENTS rule");
    expect(withoutCompat).not.toContain("Compat CLAUDE rule");

    const withCompat = readAgentInstructions(dir, { instructionCompat: true });
    expect(withCompat).toContain("Primary AGENTS rule");
    expect(withCompat).toContain("Compat CLAUDE rule");
    expect(withCompat).toContain("Compat Cursor rule");
  });

  it("renders multi-repo workspace routing instructions from .hooman/workspace.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-workspace-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, ".hooman"), { recursive: true });
    writeFileSync(
      join(dir, ".hooman", "workspace.json"),
      JSON.stringify({
        name: "Multi-Repo Engineering",
        repos: [
          {
            name: "web",
            path: "apps/web",
            role: "Public storefront and pricing",
            defaultBranch: "staging",
            verifyCommand: "npm run typecheck && npm run test",
          },
          {
            name: "api",
            path: "services/api",
            role: "Backend endpoints",
            verifyCommand: "npm test",
          },
        ],
        rules: ["Never push directly to staging or production."],
      }),
    );

    const rendered = readWorkspaceRoutingInstructions(dir);
    expect(rendered).toContain("## Workspace routing: Multi-Repo Engineering");
    expect(rendered).toContain("**web** (`apps/web`)");
    expect(rendered).toContain("branch: `staging`");
    expect(rendered).toContain("verify: `npm run typecheck && npm run test`");
    expect(rendered).toContain("Never push directly to staging or production.");
  });
});
