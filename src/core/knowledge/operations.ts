import { z } from "zod";
import type { KnowledgeStore } from "./store.js";
import {
  recordSchema,
  searchSchema,
  graphSchema,
  reviewSchema,
} from "./schema.js";

function operation<S extends z.ZodObject>(
  name: string,
  description: string,
  schema: S,
  run: (input: z.output<S>) => Promise<unknown>,
) {
  return {
    name,
    description,
    schema,
    call: async (input: unknown) =>
      JSON.stringify(await run(schema.parse(input))),
  };
}
export function operations(store: KnowledgeStore) {
  return [
    operation(
      "knowledge_search",
      "Search current project assertions with status and source citations.",
      searchSchema,
      (x) => store.search(x.query, x.limit),
    ),
    operation(
      "knowledge_graph",
      "Explore current observations and directed edges from a name or alias.",
      graphSchema,
      (x) => store.graph(x.name, x.depth),
    ),
    operation(
      "knowledge_history",
      "Read a fact, its evidence, revisions and review events.",
      z.object({ id: z.string().min(1) }),
      (x) => store.history(x.id),
    ),
    operation(
      "knowledge_record",
      "Record a sourced candidate observation or relationship. Never include secrets.",
      recordSchema,
      (x) => store.record(x),
    ),
    operation(
      "knowledge_review",
      "Confirm or reject an assertion after checking its evidence. Confirming a correction supersedes its predecessor.",
      reviewSchema,
      (x) => store.review(x),
    ),
  ];
}
