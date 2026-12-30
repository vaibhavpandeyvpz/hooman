import { readdirSync } from "node:fs";
import matter from "gray-matter";
import handlebars from "handlebars";
import { z } from "zod";
import type { Config } from "../config.js";
import { bundledPromptPath, readBundledPrompt } from "../prompts/bundled.js";
import { getEnvironmentPromptContext } from "../prompts/environment.js";

const frontmatter = z.strictObject({
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
  inherit: z.boolean(),
  // Delegated agents have no interactive approval flow.
  readOnly: z.literal(true),
});

export type SubagentKindConfig = z.infer<typeof frontmatter>;

export type SubagentSource = SubagentKindConfig & {
  id: string;
  promptPath: string;
  body: string;
};

export type SubagentKindDefinition = Omit<SubagentSource, "body"> & {
  allowedTools: readonly string[];
  instructions: string;
};

export type SubagentRegistry = {
  kinds: readonly SubagentKindDefinition[];
  byId: ReadonlyMap<string, SubagentKindDefinition>;
};

const READ_ONLY_TOOLS = [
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

export function parseSubagentMarkdown(
  filename: string,
  source: string,
): SubagentSource {
  const promptPath = `agents/${filename}`;
  try {
    const id = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(filename)?.[1];
    if (!id)
      throw new Error("Expected a lowercase kebab-case Markdown filename.");
    // Accept only YAML, even when the Markdown came from an untrusted package.
    if (!/^---\r?\n/.test(source))
      throw new Error("Expected YAML frontmatter.");
    const { data, content } = matter(source, { strict: true, safeLoad: true });
    const metadata = frontmatter.parse(data);
    const body = content.trim();
    if (!body) throw new Error("Expected non-empty instructions.");
    return { ...metadata, id, promptPath, body };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Invalid subagent definition ${promptPath}: ${message}`, {
      cause,
    });
  }
}

function renderSubagent(
  { body, ...metadata }: SubagentSource,
  render: (body: string) => string,
  systemPrompt?: string,
) {
  const instructions = render(body).trim();
  if (!instructions)
    throw new Error(`Empty rendered instructions in ${metadata.promptPath}.`);
  const base = metadata.inherit && systemPrompt?.trim();
  return {
    ...metadata,
    instructions: base ? `${base}\n\n---\n\n${instructions}` : instructions,
  };
}

export function parseSubagentDefinition(
  filename: string,
  source: string,
  context: Record<string, unknown>,
  systemPrompt?: string,
) {
  return renderSubagent(
    parseSubagentMarkdown(filename, source),
    (body) => handlebars.compile(body)(context),
    systemPrompt,
  );
}

export function createSubagentRegistry(
  config: Config,
  options?: {
    knownTools?: readonly string[];
    systemPrompt?: string;
    pluginSubagents?: readonly SubagentSource[];
  },
): SubagentRegistry {
  const context = {
    name: config.name,
    llm: config.llm,
    environment: getEnvironmentPromptContext(),
    compaction: config.compaction,
  };
  const known = options?.knownTools;
  const allowedTools = READ_ONLY_TOOLS.filter(
    (name) => !known || known.includes(name),
  );
  const files = readdirSync(bundledPromptPath("agents"), {
    withFileTypes: true,
  })
    .filter((file) => file.isFile() && file.name.endsWith(".md"))
    .map((file) => file.name)
    .sort();
  if (!files.length) throw new Error("No bundled subagent definitions found.");
  const kinds = files.map((file) => ({
    ...parseSubagentDefinition(
      file,
      readBundledPrompt("agents", file),
      context,
      options?.systemPrompt,
    ),
    allowedTools,
  }));
  const byId = new Map(kinds.map((kind) => [kind.id, kind]));
  for (const source of options?.pluginSubagents ?? []) {
    if (byId.has(source.id)) {
      console.warn(`Skipping duplicate subagent kind ${source.id}.`);
      continue;
    }
    try {
      // Package text never runs as a Handlebars program or sees provider options.
      const kind = {
        ...renderSubagent(
          source,
          (body) => body.replaceAll("{{name}}", () => config.name),
          options?.systemPrompt,
        ),
        allowedTools,
      };
      kinds.push(kind);
      byId.set(kind.id, kind);
    } catch (error) {
      console.warn(`Skipping plugin subagent ${source.id}.`, error);
    }
  }
  return { kinds, byId };
}
