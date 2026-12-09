import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  findWorkflow,
  loadWorkflows,
  runWorkflow,
} from "../src/core/workflows/index.js";
import {
  installPack,
  listInstalledPacks,
  verifyInstalledPacks,
} from "../src/core/packs/index.js";
import { initOrgWorkspace } from "../src/core/org-init/index.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("declarative workflows, versioned packs & universal org init", () => {
  it("loads YAML workflows and executes shell, agent, approval & artifact steps", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-wf-"));
    tempDirs.push(dir);
    const wfDir = join(dir, ".hooman", "workflows");
    mkdirSync(wfDir, { recursive: true });

    writeFileSync(
      join(wfDir, "release-check.yaml"),
      `name: release-check
vars:
  envName: staging
steps:
  - id: echo
    type: shell
    command: node -e "console.log('checked-\${envName}')"
  - id: gate
    type: approval
    prompt: "Proceed with \${envName}?"
  - id: summary
    type: agent
    mode: report-only
    prompt: "Summarize \${step.echo.output}"
`,
    );

    expect(loadWorkflows(wfDir)).toHaveLength(1);
    const found = findWorkflow("release-check", wfDir);
    expect(found).not.toBeNull();

    const okRun = await runWorkflow(found!.definition, {
      cwd: dir,
      askApproval: async () => true,
      runAgent: async (prompt) => `Agent saw: ${prompt}`,
    });
    expect(okRun.ok).toBe(true);
    expect(okRun.steps[0]?.output).toContain("checked-staging");
    expect(okRun.steps[2]?.output).toContain("checked-staging");

    const deniedRun = await runWorkflow(found!.definition, {
      cwd: dir,
      askApproval: async () => false,
    });
    expect(deniedRun.ok).toBe(false);
    expect(deniedRun.steps).toHaveLength(2);
    expect(deniedRun.steps[1]?.status).toBe("rejected");
  });

  it("installs, locks, and verifies packs while rejecting hardcoded secrets in mcp templates", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-pack-"));
    tempDirs.push(dir);
    const packSrc = join(dir, "sample-pack");
    const target = join(dir, "workspace");
    mkdirSync(join(packSrc, "skills", "demo"), { recursive: true });
    mkdirSync(target, { recursive: true });

    writeFileSync(
      join(packSrc, "skills", "demo", "SKILL.md"),
      "---\nname: demo\ndescription: demo skill\n---\nHello",
    );
    writeFileSync(
      join(packSrc, "mcp.template.json"),
      JSON.stringify({ github: { token: "${GITHUB_TOKEN}" } }),
    );
    writeFileSync(
      join(packSrc, "hooman-pack.json"),
      JSON.stringify({
        name: "acme-starter",
        version: "1.0.0",
        skillsDir: "skills",
        mcpTemplate: "mcp.template.json",
      }),
    );

    const installed = installPack(packSrc, target);
    expect(installed.name).toBe("acme-starter");
    expect(listInstalledPacks(target)).toHaveLength(1);
    expect(verifyInstalledPacks(target)).toEqual([
      { name: "acme-starter", ok: true },
    ]);

    // Tampering fails verify
    writeFileSync(
      join(target, ".hooman", "skills", "demo", "SKILL.md"),
      "tampered",
    );
    expect(verifyInstalledPacks(target)[0]?.ok).toBe(false);

    // Hardcoded secret in mcp template is rejected
    const fakeKey = `sk-ant-${"a".repeat(25)}`;
    writeFileSync(
      join(packSrc, "mcp.template.json"),
      JSON.stringify({ anthropic: { apiKey: fakeKey } }),
    );
    expect(() => installPack(packSrc, target)).toThrow(/hardcoded credential/);
  });

  it("scaffolds a complete universal org workspace and auto-detects child git repos", () => {
    const dir = mkdtempSync(join(tmpdir(), "hooman-init-org-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "web-app", ".git"), { recursive: true });
    mkdirSync(join(dir, "api-service", ".git"), { recursive: true });

    const res = initOrgWorkspace({
      targetDir: dir,
      orgName: "Acme Corp",
      preset: "full",
    });

    expect(res.detectedRepos).toEqual(["api-service", "web-app"]);
    const ws = JSON.parse(
      readFileSync(join(dir, ".hooman", "workspace.json"), "utf8"),
    ) as { repos: Array<{ name: string }> };
    expect(ws.repos.map((r) => r.name)).toEqual(["api-service", "web-app"]);
    expect(readFileSync(join(dir, "PR_REVIEW_LESSONS.md"), "utf8")).toContain(
      "Acme Corp",
    );
  });
});
