import { projectId } from "../utils/project-registry.js";
import { PrismaKnowledgeStore, type KnowledgeStore } from "./store.js";

export function projectKnowledgeStore(cwd?: string): KnowledgeStore {
  return new PrismaKnowledgeStore(projectId(cwd));
}
