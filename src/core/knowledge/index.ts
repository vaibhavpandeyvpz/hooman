export {
  KNOWLEDGE_SCOPES,
  KNOWLEDGE_ENTITY_TYPES,
  KNOWLEDGE_AUTHORITIES,
  KNOWLEDGE_STATUSES,
  KNOWLEDGE_EVENT_TYPES,
  AUTHORITY_WEIGHTS,
  KnowledgeRecordInputSchema,
  type KnowledgeScope,
  type KnowledgeEntityType,
  type KnowledgeAuthority,
  type KnowledgeStatus,
  type KnowledgeEventType,
  type KnowledgeRecordInput,
  type KnowledgeRecord,
  type KnowledgeEvent,
  type KnowledgeCitation,
  type KnowledgeSearchHit,
  type KnowledgeSearchResponse,
} from "./schema.js";
export { KnowledgeStore, type KnowledgeSearchOptions } from "./store.js";
export {
  KNOWLEDGE_SEARCH_TOOL_NAME,
  KNOWLEDGE_UPSERT_TOOL_NAME,
  KNOWLEDGE_CORRECT_TOOL_NAME,
  createKnowledgeTools,
} from "./tools.js";
export { startKnowledgeMcpServer } from "./mcp-server.js";
