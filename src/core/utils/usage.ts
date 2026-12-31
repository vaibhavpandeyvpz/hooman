import type { Usage } from "@strands-agents/sdk";

/**
 * Providers disagree on what `usage.inputTokens` means:
 *
 * - Anthropic-style (Anthropic, Bedrock): `inputTokens` is only the uncached
 *   portion of the prompt; cache reads/writes are reported separately and are
 *   *additive* (total prompt = input + cacheRead + cacheWrite).
 * - Total-inclusive (OpenAI, and every Vercel AI SDK adapter): `inputTokens`
 *   is the full prompt, including any cache reads and writes.
 *
 * Model factories register total-inclusive instances here so metadata meters
 * can convert their usage to the additive shape before summing. This is done
 * only at the meter feed points — the raw usage must stay untouched for the
 * Strands agent loop, which uses `usage.inputTokens` as the context size for
 * proactive compaction estimates.
 */
const totalInclusiveInputModels = new WeakSet<object>();

/** Mark a model whose `usage.inputTokens` already includes cached input. */
export function markTotalInclusiveInputUsage(model: object): void {
  totalInclusiveInputModels.add(model);
}

/**
 * Convert a usage report to the additive (Anthropic-style) shape: when the
 * model reports total-inclusive input, subtract reads and writes from
 * `inputTokens`/`totalTokens` so `input + cacheRead + cacheWrite` is the true
 * prompt total regardless of provider. No-op for additive models.
 */
export function toAdditiveUsage<T extends Partial<Usage>>(
  usage: T,
  model: object | null | undefined,
): T {
  if (!model || !totalInclusiveInputModels.has(model)) {
    return usage;
  }
  const cached =
    (usage.cacheReadInputTokens ?? 0) + (usage.cacheWriteInputTokens ?? 0);
  if (cached <= 0) {
    return usage;
  }
  return {
    ...usage,
    ...(usage.inputTokens !== undefined && {
      inputTokens: Math.max(0, usage.inputTokens - cached),
    }),
    ...(usage.totalTokens !== undefined && {
      totalTokens: Math.max(0, usage.totalTokens - cached),
    }),
  };
}
