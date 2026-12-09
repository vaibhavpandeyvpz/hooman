import { tool, type Tool } from "@strands-agents/sdk";
import { z } from "zod";
import { knowledgeDbPath } from "../utils/paths.js";
import {
  KNOWLEDGE_AUTHORITIES,
  KNOWLEDGE_ENTITY_TYPES,
  KNOWLEDGE_SCOPES,
} from "./schema.js";
import { KnowledgeStore } from "./store.js";

export const KNOWLEDGE_SEARCH_TOOL_NAME = "knowledge_search";
export const KNOWLEDGE_UPSERT_TOOL_NAME = "knowledge_upsert";
export const KNOWLEDGE_CORRECT_TOOL_NAME = "knowledge_correct";

export function createKnowledgeTools(options?: { dbPath?: string }): Tool[] {
  const resolveStore = () =>
    new KnowledgeStore(options?.dbPath ?? knowledgeDbPath("project"));

  return [
    tool({
      name: KNOWLEDGE_SEARCH_TOOL_NAME,
      description:
        "Search the local grounded knowledge & decision store (people, companies, projects, confirmed decisions, follow-ups). Always cite returned source/slug references; if ungrounded, say you don't have verified information on that.",
      inputSchema: z.object({
        query: z.string().trim().min(1),
        types: z.array(z.enum(KNOWLEDGE_ENTITY_TYPES)).optional(),
        entityScope: z.string().trim().min(1).optional(),
        limit: z.number().int().min(1).max(25).optional(),
      }),
      callback: ({ query, types, entityScope, limit }) => {
        const store = resolveStore();
        try {
          const result = store.search(query, { types, entityScope, limit });
          return JSON.stringify(result, null, 2);
        } finally {
          store.close();
        }
      },
    }),
    tool({
      name: KNOWLEDGE_UPSERT_TOOL_NAME,
      description:
        "Save or update a structured knowledge entity or authority-weighted decision (with optional supersedesId) and append to its audit timeline.",
      inputSchema: z.object({
        scope: z.enum(KNOWLEDGE_SCOPES).optional(),
        type: z.enum(KNOWLEDGE_ENTITY_TYPES),
        slug: z.string().trim().min(1).optional(),
        title: z.string().trim().min(1),
        compiledTruth: z.string().trim().min(1),
        authority: z.enum(KNOWLEDGE_AUTHORITIES).optional(),
        supersedesId: z.string().trim().min(1).optional(),
        entityScope: z.string().trim().min(1).optional(),
        source: z.string().trim().min(1).optional(),
        tags: z.array(z.string().trim().min(1)).optional(),
      }),
      callback: (input) => {
        const store = resolveStore();
        try {
          const saved = store.upsertRecord({
            ...input,
            actor: "agent",
          });
          return JSON.stringify(saved, null, 2);
        } finally {
          store.close();
        }
      },
    }),
    tool({
      name: KNOWLEDGE_CORRECT_TOOL_NAME,
      description:
        "Flag a knowledge record as wrong or confirm an authoritative correction that supersedes the prior record.",
      inputSchema: z.object({
        action: z.enum(["flag_wrong", "confirm_correction"]),
        recordId: z.string().trim().min(1),
        reasonOrTruth: z.string().trim().min(1),
        actor: z.string().trim().min(1).optional(),
        authority: z.enum(KNOWLEDGE_AUTHORITIES).optional(),
      }),
      callback: ({ action, recordId, reasonOrTruth, actor, authority }) => {
        const store = resolveStore();
        try {
          if (action === "flag_wrong") {
            const flagged = store.flagWrong(
              recordId,
              actor ?? "user",
              reasonOrTruth,
            );
            return flagged
              ? JSON.stringify(flagged, null, 2)
              : `Knowledge record '${recordId}' not found.`;
          }
          const corrected = store.confirmCorrection({
            recordId,
            correctedTruth: reasonOrTruth,
            actor: actor ?? "owner",
            authority: authority ?? "owner",
          });
          return JSON.stringify(corrected, null, 2);
        } finally {
          store.close();
        }
      },
    }),
  ];
}
