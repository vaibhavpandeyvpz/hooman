import { spawn } from "node:child_process";
import { ArtifactStore } from "../artifacts/index.js";
import type { WorkflowDefinition } from "./schema.js";

export type WorkflowStepResult = {
  id: string;
  type: string;
  status: "ok" | "failed" | "skipped" | "rejected";
  output: string;
};

export type WorkflowRunResult = {
  name: string;
  ok: boolean;
  steps: WorkflowStepResult[];
};

export type WorkflowExecutorDeps = {
  cwd: string;
  vars?: Record<string, string>;
  runAgent?: (prompt: string, mode?: string) => Promise<string>;
  runParallel?: (
    tasks: Array<{ kind: string; query: string }>,
  ) => Promise<string>;
  askApproval?: (prompt: string) => Promise<boolean>;
  artifactStore?: ArtifactStore;
};

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\$\{([a-zA-Z0-9_.-]+)\}/g, (_match, key: string) => {
    return key in vars ? (vars[key] ?? "") : "";
  });
}

function runShell(
  command: string,
  cwd: string,
): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout?.on("data", (c: Buffer) => {
      out += c.toString("utf8");
    });
    child.stderr?.on("data", (c: Buffer) => {
      out += c.toString("utf8");
    });
    child.on("error", (err) => {
      resolve({ code: 1, output: err.message });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, output: out.trim() });
    });
  });
}

export async function runWorkflow(
  workflow: WorkflowDefinition,
  deps: WorkflowExecutorDeps,
): Promise<WorkflowRunResult> {
  const vars: Record<string, string> = {
    ...(workflow.vars ?? {}),
    ...(deps.vars ?? {}),
  };
  const results: WorkflowStepResult[] = [];
  let overallOk = true;

  for (const step of workflow.steps) {
    if (step.when) {
      const condVal = interpolate(step.when, vars).trim().toLowerCase();
      if (!condVal || condVal === "false" || condVal === "0") {
        results.push({
          id: step.id,
          type: step.type,
          status: "skipped",
          output: `Skipped (when=${step.when})`,
        });
        continue;
      }
    }

    if (step.type === "shell") {
      const cmd = interpolate(step.command, vars);
      const res = await runShell(cmd, deps.cwd);
      vars[`step.${step.id}.output`] = res.output;
      const ok = res.code === 0;
      results.push({
        id: step.id,
        type: step.type,
        status: ok ? "ok" : "failed",
        output: res.output,
      });
      if (!ok && !step.continueOnError) {
        overallOk = false;
        break;
      }
      continue;
    }

    if (step.type === "agent") {
      if (!deps.runAgent) {
        results.push({
          id: step.id,
          type: step.type,
          status: "failed",
          output: "No agent executor provided for workflow step.",
        });
        if (!step.continueOnError) {
          overallOk = false;
          break;
        }
        continue;
      }
      try {
        const out = await deps.runAgent(
          interpolate(step.prompt, vars),
          step.mode,
        );
        vars[`step.${step.id}.output`] = out;
        results.push({
          id: step.id,
          type: step.type,
          status: "ok",
          output: out,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        results.push({
          id: step.id,
          type: step.type,
          status: "failed",
          output: msg,
        });
        if (!step.continueOnError) {
          overallOk = false;
          break;
        }
      }
      continue;
    }

    if (step.type === "parallel") {
      if (!deps.runParallel) {
        results.push({
          id: step.id,
          type: step.type,
          status: "failed",
          output: "No parallel subagent executor provided.",
        });
        if (!step.continueOnError) {
          overallOk = false;
          break;
        }
        continue;
      }
      const tasks = step.tasks.map((t) => ({
        kind: t.kind,
        query: interpolate(t.query, vars),
      }));
      const out = await deps.runParallel(tasks);
      vars[`step.${step.id}.output`] = out;
      results.push({
        id: step.id,
        type: step.type,
        status: "ok",
        output: out,
      });
      continue;
    }

    if (step.type === "approval") {
      const approved = deps.askApproval
        ? await deps.askApproval(interpolate(step.prompt, vars))
        : false;
      if (!approved) {
        results.push({
          id: step.id,
          type: step.type,
          status: "rejected",
          output: "Human approval rejected or unavailable.",
        });
        overallOk = false;
        break;
      }
      results.push({
        id: step.id,
        type: step.type,
        status: "ok",
        output: "Approved.",
      });
      continue;
    }

    if (step.type === "artifact") {
      const store = deps.artifactStore ?? new ArtifactStore();
      const saved = store.save({
        type: step.artifactType,
        title: interpolate(step.title, vars),
        content: interpolate(step.content, vars),
        actor: `workflow:${workflow.name}`,
      });
      vars[`step.${step.id}.path`] = saved.filePath;
      results.push({
        id: step.id,
        type: step.type,
        status: "ok",
        output: saved.filePath,
      });
    }
  }

  return {
    name: workflow.name,
    ok: overallOk,
    steps: results,
  };
}
