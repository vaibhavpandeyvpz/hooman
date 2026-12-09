import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localOrgPath } from "../utils/paths.js";
import {
  PeopleDirectorySchema,
  TopicTaxonomySchema,
  type OrgPerson,
  type PeopleDirectory,
  type TopicTaxonomy,
} from "./schema.js";

export function loadPeopleDirectory(orgDir?: string): PeopleDirectory {
  const filePath = join(orgDir ?? localOrgPath(), "people.json");
  if (!existsSync(filePath)) {
    return { members: [] };
  }
  try {
    const parsed = PeopleDirectorySchema.safeParse(
      JSON.parse(readFileSync(filePath, "utf8")),
    );
    return parsed.success ? parsed.data : { members: [] };
  } catch {
    return { members: [] };
  }
}

export function loadTopicTaxonomy(orgDir?: string): TopicTaxonomy {
  const filePath = join(orgDir ?? localOrgPath(), "topics.json");
  if (!existsSync(filePath)) {
    return { topics: [] };
  }
  try {
    const parsed = TopicTaxonomySchema.safeParse(
      JSON.parse(readFileSync(filePath, "utf8")),
    );
    return parsed.success ? parsed.data : { topics: [] };
  } catch {
    return { topics: [] };
  }
}

export function resolveCallerContext(
  channelOrActorId: string,
  directory: PeopleDirectory,
): OrgPerson | null {
  const needle = channelOrActorId.trim().toLowerCase();
  if (!needle) {
    return null;
  }
  return (
    directory.members.find(
      (m) =>
        m.id.toLowerCase() === needle ||
        m.channelIds.some((cid) => cid.toLowerCase() === needle),
    ) ?? null
  );
}

export type TopicAccessResult =
  { allowed: true } | { allowed: false; reason: string };

/**
 * Enforces role-scoped access to sensitive org topics (e.g., financials,
 * customer records, HR) based on `.hooman/org/people.json` & `topics.json`.
 */
export function checkTopicAccess(
  caller: OrgPerson | null,
  topicId: string,
  taxonomy: TopicTaxonomy,
): TopicAccessResult {
  const topic = taxonomy.topics.find(
    (t) => t.id.toLowerCase() === topicId.trim().toLowerCase(),
  );
  if (!topic || topic.requiredScopes.length === 0) {
    return { allowed: true };
  }
  if (!caller) {
    return {
      allowed: false,
      reason: `Topic "${topic.name}" requires verified org role scopes (${topic.requiredScopes.join(", ")}).`,
    };
  }
  if (caller.scopes.includes("admin")) {
    return { allowed: true };
  }
  const hasAll = topic.requiredScopes.every((req) =>
    caller.scopes.includes(req),
  );
  if (!hasAll) {
    return {
      allowed: false,
      reason: `Caller "${caller.name}" (${caller.role}) lacks required scope(s) for topic "${topic.name}": ${topic.requiredScopes.join(", ")}.`,
    };
  }
  return { allowed: true };
}
