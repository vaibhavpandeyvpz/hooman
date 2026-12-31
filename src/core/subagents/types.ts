/** Serializable view of a delegation. Never includes model state or connections. */
export type SubagentSnapshot = {
  id: string;
  toolUseId: string;
  kind: string;
  name: string;
  query: string;
  model?: string;
  status: "running" | "stopping" | "stopped" | "completed" | "failed";
  startedAt: number;
  finishedAt?: number;
  tokens?: number;
  thinkingTokens: number;
  truncated: boolean;
  entries: {
    type: "output" | "thinking" | "call" | "result" | "steering" | "error";
    id: number;
    at: number;
    toolUseId?: string;
    tool?: string;
    text: string;
  }[];
};
