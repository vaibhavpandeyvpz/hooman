import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import matter from "gray-matter";
import { localWorkflowsPath } from "../utils/paths.js";
import { WorkflowDefinitionSchema, type WorkflowDefinition } from "./schema.js";

function parseWorkflowFile(filePath: string): WorkflowDefinition | null {
  const raw = readFileSync(filePath, "utf8");
  let data: unknown;
  if (filePath.toLowerCase().endsWith(".json")) {
    data = JSON.parse(raw);
  } else {
    // Parse YAML cleanly via gray-matter's bundled js-yaml parser.
    const wrapped = raw.trimStart().startsWith("---")
      ? raw
      : `---\n${raw}\n---\n`;
    data = matter(wrapped).data;
  }
  const parsed = WorkflowDefinitionSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export type LoadedWorkflow = {
  id: string;
  filePath: string;
  definition: WorkflowDefinition;
};

export function loadWorkflows(dir?: string): LoadedWorkflow[] {
  const workflowsDir = dir ?? localWorkflowsPath();
  if (!existsSync(workflowsDir)) {
    return [];
  }
  const files = readdirSync(workflowsDir)
    .filter((f) => /\.(?:ya?ml|json)$/i.test(f))
    .sort((a, b) => a.localeCompare(b));

  const out: LoadedWorkflow[] = [];
  for (const file of files) {
    const filePath = join(workflowsDir, file);
    try {
      const def = parseWorkflowFile(filePath);
      if (!def) {
        continue;
      }
      out.push({
        id: basename(file).replace(/\.(?:ya?ml|json)$/i, ""),
        filePath,
        definition: def,
      });
    } catch {
      continue;
    }
  }
  return out;
}

export function findWorkflow(
  nameOrId: string,
  dir?: string,
): LoadedWorkflow | null {
  const target = nameOrId.trim().toLowerCase();
  return (
    loadWorkflows(dir).find(
      (item) =>
        item.id.toLowerCase() === target ||
        item.definition.name.toLowerCase() === target,
    ) ?? null
  );
}
