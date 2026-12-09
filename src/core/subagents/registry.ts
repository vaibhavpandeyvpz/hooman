import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import matter from "gray-matter";
import handlebars from "handlebars";
import { z } from "zod";
import { MODEL_TIERS, type Config, type ModelTier } from "../config.js";
import { hasBundledPrompt, readBundledPrompt } from "../prompts/bundled.js";
import { getEnvironmentPromptContext } from "../prompts/environment.js";
import { agentsPath, localAgentsPath } from "../utils/paths.js";

const { compile } = handlebars;
const SECTION_BREAK = "\n\n---\n\n";

export type SubagentKindConfig = {
  id: string;
  name: string;
  promptPath: string;
  description: string;
  allowedTools: readonly string[];
  readOnly: boolean;
  inheritBasePrompt: boolean;
  modelTier?: ModelTier;
  sourcePath?: string;
  custom?: boolean;
};

export type SubagentKindDefinition = Omit<SubagentKindConfig, "promptPath"> & {
  promptPath: string;
  instructions: string;
};

export type SubagentRegistry = {
  kinds: readonly SubagentKindDefinition[];
  byId: ReadonlyMap<string, SubagentKindDefinition>;
};

const DEFAULT_ALLOWED_TOOLS = [
  "read_file",
  "read_multiple_files",
  "list_directory",
  "directory_tree",
  "grep",
  "get_file_info",
  "fetch",
  "web_search",
  "think",
] as const;

const DEFAULT_WRITE_TOOLS = [
  ...DEFAULT_ALLOWED_TOOLS,
  "edit_file",
  "edit_multiple_files",
  "create_directory",
  "move_file",
  "shell",
  "shell_output",
  "shell_stop",
] as const;

const BUILTIN_SUBAGENT_KINDS: readonly SubagentKindConfig[] = [
  {
    id: "research",
    name: "Research",
    promptPath: "agents/research.md",
    description: "explores the workspace to gather information",
    allowedTools: DEFAULT_ALLOWED_TOOLS,
    readOnly: true,
    inheritBasePrompt: true,
  },
  {
    id: "code-review",
    name: "Code Review",
    promptPath: "agents/code-review.md",
    description: "reviews code, changes, and plans for risks and regressions",
    allowedTools: DEFAULT_ALLOWED_TOOLS,
    readOnly: true,
    inheritBasePrompt: true,
  },
  {
    id: "quality-analyst",
    name: "Quality Analyst",
    promptPath: "agents/quality-analyst.md",
    description: "investigates test/build behaviors and likely failure causes",
    allowedTools: DEFAULT_ALLOWED_TOOLS,
    readOnly: true,
    inheritBasePrompt: true,
  },
  {
    id: "design-review",
    name: "Design Review",
    promptPath: "agents/design-review.md",
    description:
      "reviews HTML design artifacts (and screenshots) against DESIGN.md and craft rules",
    allowedTools: DEFAULT_ALLOWED_TOOLS,
    readOnly: true,
    inheritBasePrompt: true,
  },
];

const CustomSubagentFrontmatterSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1),
  modelTier: z.enum(MODEL_TIERS).optional(),
  readOnly: z.boolean().optional(),
  tools: z.array(z.string().trim().min(1)).optional(),
  inheritBasePrompt: z.boolean().optional(),
});

function promptContext(config: Config): Record<string, unknown> {
  return {
    name: config.name,
    llm: config.llm,
    environment: getEnvironmentPromptContext(),
    compaction: config.compaction,
  };
}

function renderTemplateText(
  config: Config,
  raw: string,
  inheritBasePrompt: boolean,
  baseSystemPrompt?: string,
): string {
  const rendered = compile(raw)(promptContext(config)).trim();
  const sections = inheritBasePrompt
    ? [baseSystemPrompt?.trim(), rendered]
    : [rendered];
  return sections.filter(Boolean).join(SECTION_BREAK).trim();
}

function renderInstructions(
  config: Config,
  kind: SubagentKindConfig,
  baseSystemPrompt?: string,
): string {
  if (!hasBundledPrompt(...kind.promptPath.split("/"))) {
    throw new Error(
      `Subagent '${kind.id}' instructions file not found: ${kind.promptPath}`,
    );
  }
  const raw = readBundledPrompt(...kind.promptPath.split("/"));
  if (!raw) {
    throw new Error(
      `Subagent '${kind.id}' instructions file is empty: ${kind.promptPath}`,
    );
  }
  const instructions = renderTemplateText(
    config,
    raw,
    kind.inheritBasePrompt,
    baseSystemPrompt,
  );
  if (!instructions) {
    throw new Error(
      `Subagent '${kind.id}' instructions rendered to empty content.`,
    );
  }
  return instructions;
}

type LoadedCustomSubagent = {
  config: SubagentKindConfig;
  body: string;
};

function slugifyId(stem: string): string {
  return stem
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function loadCustomSubagentsFromDir(dir: string): LoadedCustomSubagent[] {
  if (!dir || !existsSync(dir)) {
    return [];
  }
  let files: string[];
  try {
    files = readdirSync(dir)
      .filter((entry) => entry.toLowerCase().endsWith(".md"))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }

  const loaded: LoadedCustomSubagent[] = [];
  for (const file of files) {
    const filePath = join(dir, file);
    try {
      const raw = readFileSync(filePath, "utf8");
      const parsed = matter(raw);
      const fm = CustomSubagentFrontmatterSchema.safeParse(parsed.data);
      if (!fm.success) {
        continue;
      }
      const id = fm.data.id ?? slugifyId(basename(file, ".md"));
      if (!id) {
        continue;
      }
      const readOnly = fm.data.readOnly ?? true;
      const body = parsed.content.trim();
      if (!body) {
        continue;
      }
      loaded.push({
        config: {
          id,
          name: fm.data.name ?? id,
          promptPath: filePath,
          description: fm.data.description,
          allowedTools:
            fm.data.tools ??
            (readOnly ? DEFAULT_ALLOWED_TOOLS : DEFAULT_WRITE_TOOLS),
          readOnly,
          inheritBasePrompt: fm.data.inheritBasePrompt ?? true,
          modelTier: fm.data.modelTier,
          sourcePath: filePath,
          custom: true,
        },
        body,
      });
    } catch {
      continue;
    }
  }
  return loaded;
}

export function createSubagentRegistry(
  config: Config,
  options?: {
    knownTools?: readonly string[];
    systemPrompt?: string;
    userAgentsDir?: string;
    projectAgentsDir?: string;
  },
): SubagentRegistry {
  const knownTools = options?.knownTools;
  const filterTools = (tools: readonly string[]) =>
    knownTools
      ? tools.filter((toolName) => knownTools.includes(toolName))
      : [...tools];

  const byId = new Map<string, SubagentKindDefinition>();

  for (const kind of BUILTIN_SUBAGENT_KINDS) {
    byId.set(kind.id, {
      ...kind,
      allowedTools: filterTools(kind.allowedTools),
      instructions: renderInstructions(config, kind, options?.systemPrompt),
    });
  }

  const userCustom = loadCustomSubagentsFromDir(
    options?.userAgentsDir ?? agentsPath(),
  );
  const projectCustom = loadCustomSubagentsFromDir(
    options?.projectAgentsDir ?? localAgentsPath(),
  );

  for (const entry of [...userCustom, ...projectCustom]) {
    const instructions = renderTemplateText(
      config,
      entry.body,
      entry.config.inheritBasePrompt,
      options?.systemPrompt,
    );
    if (!instructions) {
      continue;
    }
    byId.set(entry.config.id, {
      ...entry.config,
      allowedTools: filterTools(entry.config.allowedTools),
      instructions,
    });
  }

  return {
    kinds: [...byId.values()],
    byId,
  };
}
