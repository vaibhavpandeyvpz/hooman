import type { SubagentSnapshot } from "./types.js";

export type SubagentMessage = {
  id: string;
  role: "user" | "assistant" | "tool" | "thought" | "error";
  text: string;
  startedAt: number;
  finishedAt?: number;
  tool?: string;
  result?: string;
  failed?: boolean;
};

/** Pair parallel calls by ID, preserving their original positions in the conversation. */
export function subagentMessages(
  run: Pick<SubagentSnapshot, "entries" | "query" | "startedAt" | "finishedAt">,
): SubagentMessage[] {
  const messages: SubagentMessage[] = [
    {
      id: "assignment",
      role: "user",
      text: run.query,
      startedAt: run.startedAt,
      finishedAt: run.startedAt,
    },
  ];
  const calls = new Map<string, SubagentMessage>();
  for (const [index, entry] of run.entries.entries()) {
    const { type, text, tool, toolUseId, at } = entry;
    if (type === "result" || (type === "error" && tool)) {
      const call = toolUseId && calls.get(toolUseId);
      if (call) {
        call.result = text;
        call.failed = type === "error";
        call.finishedAt = at;
        continue;
      }
    }
    const message: SubagentMessage = {
      id: String(entry.id),
      role:
        type === "thinking"
          ? "thought"
          : type === "output"
            ? "assistant"
            : type === "steering"
              ? "user"
              : tool
                ? "tool"
                : "error",
      text,
      startedAt: at,
      finishedAt: run.entries[index + 1]?.at ?? run.finishedAt,
    };
    if (tool) {
      message.tool = tool;
      if (type === "call") {
        message.finishedAt = run.finishedAt;
        message.failed = !!run.finishedAt;
        if (toolUseId) calls.set(toolUseId, message);
      } else {
        message.result = text;
        message.text = "";
        message.failed = type === "error";
        message.finishedAt = at;
      }
    }
    messages.push(message);
  }
  return messages;
}
