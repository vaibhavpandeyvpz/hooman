import type { ReasoningEffort } from "../models/types.js";

/**
 * Ordered effort rungs cycled by the chat Shift+Tab shortcut and `/effort`.
 * `undefined` is the "off" (no reasoning) rung.
 */
export const REASONING_EFFORT_CYCLE = [
  undefined,
  "minimal",
  "low",
  "medium",
  "high",
] as const;

/** Selectable effort levels (the {@link REASONING_EFFORT_CYCLE} minus "off"). */
export const REASONING_EFFORT_LEVELS = [
  "minimal",
  "low",
  "medium",
  "high",
] as const;

/** Sentinel value used to represent the "off" rung in pickers/config options. */
export const REASONING_EFFORT_OFF = "off";

/** Advance one rung through {@link REASONING_EFFORT_CYCLE}, wrapping around. */
export function nextReasoningEffort(
  current: ReasoningEffort | undefined,
  direction: 1 | -1,
): ReasoningEffort | undefined {
  const from = REASONING_EFFORT_CYCLE.indexOf(current);
  const length = REASONING_EFFORT_CYCLE.length;
  const nextIndex = (from + direction + length) % length;
  return REASONING_EFFORT_CYCLE[nextIndex];
}

/**
 * Parse a user-typed effort argument. Recognizes the four levels plus a set of
 * "off" aliases (mapped to `undefined`). Returns `null` for unrecognized input.
 * Callers should handle the empty-argument case before calling this.
 */
export function parseReasoningEffortArg(
  raw: string,
): { value: ReasoningEffort | undefined } | null {
  const t = raw.trim().toLowerCase();
  if (["off", "none", "disable", "disabled", "0"].includes(t)) {
    return { value: undefined };
  }
  const value = REASONING_EFFORT_LEVELS.find((level) => level === t);
  return value ? { value } : null;
}
