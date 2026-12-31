import { subagentMessages } from "../subagents/transcript.js";
import type { SubagentSnapshot } from "../subagents/types.js";

/** Public projection only. The inherited conversation never crosses the UI bridge. */
export type SideExchange = Pick<
  SubagentSnapshot,
  "startedAt" | "finishedAt" | "entries"
> & { question: string; answer: string };

export function sideMessages(
  exchanges: SideExchange[],
  pending?: SideExchange,
) {
  return [...exchanges, ...(pending ? [pending] : [])].flatMap(
    (turn, index) => {
      const messages = subagentMessages({ ...turn, query: turn.question });
      const final = messages.at(-1);
      if (turn.finishedAt && turn.answer) {
        if (final?.role === "assistant") final.text = turn.answer;
        else
          messages.push({
            role: "assistant",
            id: "answer",
            text: turn.answer,
            startedAt: turn.finishedAt,
            finishedAt: turn.finishedAt,
          });
      }
      return messages.map((message) => ({
        ...message,
        id: index + "-" + message.id,
      }));
    },
  );
}
export type SideRequest = {
  sessionId: string;
  id: string;
  action: "load" | "ask" | "cancel";
  question?: string;
};
export type SideDelta = { sessionId: string; id: string; delta: SideExchange };
export type SideResponse = {
  sessionId: string;
  id: string;
  exchanges?: SideExchange[];
  error?: string;
};

export function sideQuestion(text: string) {
  const match = /^\/side(?:\s+([\s\S]+))?$/i.exec(text.trim());
  return match ? (match[1]?.trim() ?? "") : undefined;
}

export function handoffText(text: string) {
  return "From side chat:\n\n" + text.trim();
}
