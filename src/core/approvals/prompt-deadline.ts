export const PROMPT_TIMEOUT_MS = {
  switchMode: 15_000,
  question: 60_000,
  permission: 30_000,
} as const;

export type PromptDeadline = { expiresAt: number; signal: AbortSignal };

/** Bound the agent's wait even when a remote prompt ignores cancellation. */
export async function waitForInput<T>(
  timeoutMs: number,
  parent: AbortSignal | undefined,
  dismissed: T,
  ask: (deadline: PromptDeadline) => Promise<T>,
): Promise<T> {
  if (parent?.aborted) return dismissed;
  const controller = new AbortController();
  const signal = parent
    ? AbortSignal.any([parent, controller.signal])
    : controller.signal;
  const expiresAt = Date.now() + timeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const cancelled = Promise.withResolvers<T>();
  const onAbort = () => cancelled.resolve(dismissed);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const result = await Promise.race([
      cancelled.promise,
      ask({ expiresAt, signal }),
    ]);
    return signal.aborted || Date.now() >= expiresAt ? dismissed : result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
