import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  KnowledgeStore,
  type KnowledgeEntityType,
} from "../knowledge/index.js";
import {
  knowledgeDbPath,
  localArtifactsPath,
  localContextHandoffsPath,
} from "../utils/paths.js";
import {
  SaveArtifactInputSchema,
  type ArtifactType,
  type SaveArtifactInput,
  type WorkflowArtifact,
} from "./schema.js";

function slugify(value: string): string {
  const clean = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean.slice(0, 48) || "artifact";
}

const SECTION_ENTITY_MAP: ReadonlyArray<{
  heading: RegExp;
  type: KnowledgeEntityType;
}> = [
  { heading: /^##\s+Decisions?\b/i, type: "decision" },
  { heading: /^##\s+Follow-?ups?\b/i, type: "follow_up" },
  { heading: /^##\s+People\b/i, type: "person" },
  { heading: /^##\s+Projects?\b/i, type: "project" },
  { heading: /^##\s+Compan(?:y|ies)\b/i, type: "company" },
];

export type ExtractedSection = {
  type: KnowledgeEntityType;
  heading: string;
  items: string[];
};

/**
 * Extracts structured bullet/paragraph entries from GBrain/gstack-style
 * markdown headings (`## Decisions`, `## Follow-ups`, `## People`, etc.).
 */
export function extractStructuredSections(
  markdown: string,
): ExtractedSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: ExtractedSection[] = [];
  let current: {
    type: KnowledgeEntityType;
    heading: string;
    lines: string[];
  } | null = null;

  const flush = () => {
    if (!current) {
      return;
    }
    const items = current.lines
      .map((l) => l.replace(/^\s*[-*•]\s+/, "").trim())
      .filter(Boolean);
    if (items.length > 0) {
      sections.push({
        type: current.type,
        heading: current.heading,
        items,
      });
    }
    current = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^##\s+/.test(trimmed)) {
      flush();
      const matched = SECTION_ENTITY_MAP.find((entry) =>
        entry.heading.test(trimmed),
      );
      if (matched) {
        current = {
          type: matched.type,
          heading: trimmed.replace(/^##\s+/, "").trim(),
          lines: [],
        };
      }
      continue;
    }
    if (current && trimmed) {
      current.lines.push(trimmed);
    }
  }
  flush();
  return sections;
}

export class ArtifactStore {
  private readonly dir: string;
  private readonly indexPath: string;
  private readonly knowledgeDb?: string;

  public constructor(options?: { dir?: string; knowledgeDbPath?: string }) {
    this.dir = options?.dir ?? localArtifactsPath();
    this.indexPath = join(this.dir, "index.jsonl");
    this.knowledgeDb = options?.knowledgeDbPath;
  }

  public save(
    input: SaveArtifactInput,
    options?: { syncKnowledge?: boolean },
  ): WorkflowArtifact {
    const parsed = SaveArtifactInputSchema.parse(input);
    mkdirSync(this.dir, { recursive: true });

    const createdAt = new Date().toISOString();
    const id = parsed.id ?? `${parsed.type}-${randomUUID().slice(0, 8)}`;
    const datePrefix = createdAt.slice(0, 10);
    const fileName = `${datePrefix}-${slugify(parsed.title)}-${id.slice(-6)}.md`;
    const filePath = join(this.dir, fileName);

    const frontmatter = [
      "---",
      `id: ${JSON.stringify(id)}`,
      `type: ${JSON.stringify(parsed.type)}`,
      `title: ${JSON.stringify(parsed.title)}`,
      ...(parsed.sessionId
        ? [`sessionId: ${JSON.stringify(parsed.sessionId)}`]
        : []),
      ...(parsed.mode ? [`mode: ${JSON.stringify(parsed.mode)}`] : []),
      ...(parsed.actor ? [`actor: ${JSON.stringify(parsed.actor)}`] : []),
      `tags: ${JSON.stringify(parsed.tags)}`,
      `createdAt: ${JSON.stringify(createdAt)}`,
      "---",
      "",
      parsed.content,
      "",
    ].join("\n");

    writeFileSync(filePath, frontmatter, "utf8");

    const preview = parsed.content.replace(/\s+/g, " ").trim().slice(0, 200);
    const artifact: WorkflowArtifact = {
      id,
      type: parsed.type,
      title: parsed.title,
      filePath,
      ...(parsed.sessionId ? { sessionId: parsed.sessionId } : {}),
      ...(parsed.mode ? { mode: parsed.mode } : {}),
      ...(parsed.actor ? { actor: parsed.actor } : {}),
      tags: parsed.tags,
      preview,
      createdAt,
    };

    appendFileSync(this.indexPath, `${JSON.stringify(artifact)}\n`, "utf8");

    if (options?.syncKnowledge !== false) {
      this.syncExtractedSections(artifact, parsed.content);
    }

    return artifact;
  }

  private syncExtractedSections(
    artifact: WorkflowArtifact,
    content: string,
  ): void {
    const sections = extractStructuredSections(content);
    if (sections.length === 0) {
      return;
    }
    const db = new KnowledgeStore(
      this.knowledgeDb ?? knowledgeDbPath("project"),
    );
    try {
      for (const section of sections) {
        for (const item of section.items) {
          const title =
            item.split(":")[0]?.trim().slice(0, 96) || item.slice(0, 96);
          db.upsertRecord({
            scope: "project",
            type: section.type,
            title,
            compiledTruth: item,
            authority: "member",
            status: "confirmed",
            source: `artifact:${artifact.id}`,
            actor: artifact.actor ?? "artifact-sync",
            tags: [...artifact.tags, artifact.type],
          });
        }
      }
    } finally {
      db.close();
    }
  }

  public list(options?: {
    type?: ArtifactType;
    sessionId?: string;
    limit?: number;
  }): WorkflowArtifact[] {
    if (!existsSync(this.indexPath)) {
      return [];
    }
    const lines = readFileSync(this.indexPath, "utf8").split(/\r?\n/);
    const out: WorkflowArtifact[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      try {
        const entry = JSON.parse(trimmed) as WorkflowArtifact;
        if (options?.type && entry.type !== options.type) {
          continue;
        }
        if (options?.sessionId && entry.sessionId !== options.sessionId) {
          continue;
        }
        out.push(entry);
      } catch {
        continue;
      }
    }
    out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return out.slice(0, options?.limit ?? 100);
  }
}

export type CompactionHandoffInput = {
  cwd?: string;
  sessionId: string;
  goal: string;
  completed?: string[];
  changedFiles?: string[];
  verifiedCommands?: string[];
  openBlockers?: string[];
};

/**
 * Writes a durable `.hooman/context/handoff-<session>.md` checkpoint so
 * long-horizon sessions preserve structured state across context compaction.
 */
export function writeCompactionHandoff(input: CompactionHandoffInput): string {
  const dir = localContextHandoffsPath(input.cwd);
  mkdirSync(dir, { recursive: true });
  const safeId = input.sessionId.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const filePath = join(dir, `handoff-${safeId}.md`);

  const section = (title: string, items?: readonly string[]) => {
    const lines =
      items && items.length > 0 ? items.map((i) => `- ${i}`) : ["- (none)"];
    return `## ${title}\n${lines.join("\n")}`;
  };

  const content = [
    `# Session handoff: ${input.sessionId}`,
    "",
    `Updated: ${new Date().toISOString()}`,
    "",
    `## Goal\n${input.goal.trim()}`,
    "",
    section("Completed", input.completed),
    "",
    section("Changed files", input.changedFiles),
    "",
    section("Verified commands", input.verifiedCommands),
    "",
    section("Open blockers", input.openBlockers),
    "",
  ].join("\n");

  writeFileSync(filePath, content, "utf8");
  return filePath;
}
