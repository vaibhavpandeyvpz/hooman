import {
  Offload,
  type ContextStrategy,
} from "@strands-agents/sdk/context-manager";
import { withCodePreviews } from "./code-preview.js";
import type { Agent } from "@strands-agents/sdk";
import type { CompactionConfig } from "../config.js";

/** Tool results larger than this many tokens are truncated as they arrive. */
const TOOL_RESULT_TRUNCATE_TOKENS = 5_000;
/** Tokens of a truncated tool result kept inline as a preview. */
const TOOL_RESULT_PREVIEW_TOKENS = 2_000;

type Percent = `${number}%`;

/** `compaction.ratio` (0..1) as a context-utilization trigger ("1%".."100%"). */
function utilizationTrigger(ratio: number): Percent {
  const percent = Math.min(100, Math.max(1, Math.round(ratio * 100)));
  return `${percent}%`;
}

/**
 * Strategy pipeline for the agent's `contextManager`:
 *
 * 1. Truncate large tool results on arrival (full content stays in the
 *    archive, retrievable via `retrieve_context`).
 * 2. Summarize older history once context utilization reaches
 *    `compaction.ratio`, keeping the last `compaction.keep` messages verbatim.
 *
 * The SDK appends an emergency truncation step and re-runs the pipeline on
 * context-window overflow.
 */
export function createContextStrategies(
  compaction: CompactionConfig,
): ContextStrategy[] {
  return [
    withCodePreviews(
      Offload.truncate("toolResults", {
        previewTokens: TOOL_RESULT_PREVIEW_TOKENS,
      }).when({ blockThreshold: TOOL_RESULT_TRUNCATE_TOKENS }),
      TOOL_RESULT_PREVIEW_TOKENS * 4,
    ),
    Offload.summarize("*").when({
      contextUtilization: utilizationTrigger(compaction.ratio),
      preserveRecent: compaction.keep,
    }),
  ];
}

export type CompactResult = {
  compacted: boolean;
  before: number;
  after: number;
};

/**
 * Summarizes older conversation history now (`/compact`), keeping the last
 * `keep` messages verbatim. Summarized content is archived by the agent's
 * context manager and stays retrievable via `retrieve_context`.
 */
export async function compactConversation(
  agent: Agent,
  keep: number,
): Promise<CompactResult> {
  const before = agent.messages.length;
  const archive = agent.contextManager?.archive;
  const strategy = Offload.summarize("*").when({
    preserveRecent: Math.max(1, keep),
  });
  strategy.init?.(agent, archive);
  const compacted = await strategy.apply({
    messages: agent.messages,
    agent,
    utilization: 0,
    ...(archive ? { archive } : {}),
  });
  return { compacted, before, after: agent.messages.length };
}
