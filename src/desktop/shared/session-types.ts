export type TextContent = { type: "text"; text: string };

/** Content blocks accepted by ACP `session/prompt` (a scoped subset: text, images, embedded resources). */
export type PromptImageContent = {
  type: "image";
  data: string;
  mimeType: string;
};
export type PromptResourceContent = {
  type: "resource";
  resource: { uri: string; mimeType?: string; text?: string; blob?: string };
};
/** A path-backed attachment sent by reference (file or directory) — the agent never reads its bytes. */
export type PromptResourceLinkContent = {
  type: "resource_link";
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
};
export type PromptContentBlock =
  | TextContent
  | PromptImageContent
  | PromptResourceContent
  | PromptResourceLinkContent;

export type FileDiff = {
  path: string;
  oldText: string | null;
  newText: string;
};

export type {
  SessionConfigOption,
  SessionUpdate,
  SessionNotification,
} from "@agentclientprotocol/sdk";
