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

export type SubagentKindDefinition = SubagentKindConfig & {
  id: string;
  promptPath: string;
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

export function parseSubagentDefinition(
  filename: string,
  source: string,
  context: Record<string, unknown>,
  systemPrompt?: string,
) {
  const promptPath = `agents/${filename}`;
  try {
    const id = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(filename)?.[1];
    if (!id)
      throw new Error("Expected a lowercase kebab-case Markdown filename.");
    const { data, content } = matter(source);
    const metadata = frontmatter.parse(data);
    const body = handlebars.compile(content)(context).trim();
    if (!body) throw new Error("Expected non-empty instructions.");
    const base = metadata.inherit && systemPrompt?.trim();
    return {
      ...metadata,
      id,
      promptPath,
      instructions: base ? `${base}\n\n---\n\n${body}` : body,
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Invalid subagent definition ${promptPath}: ${message}`, {
      cause,
    });
  }
}

export function createSubagentRegistry(
  config: Config,
  options?: { knownTools?: readonly string[]; systemPrompt?: string },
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
  return { kinds, byId: new Map(kinds.map((kind) => [kind.id, kind])) };
}
