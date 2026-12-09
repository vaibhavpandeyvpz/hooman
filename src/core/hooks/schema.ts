import { z } from "zod";

export const HOOK_EVENT_NAMES = [
  "PreToolUse",
  "PostToolUse",
  "Stop",
  "SessionStart",
  "PreCompact",
] as const;

export type HookEventName = (typeof HOOK_EVENT_NAMES)[number];

export const HookEntrySchema = z.object({
  /** Optional identifier for logging and diagnostics. */
  id: z.string().trim().min(1).optional(),
  /** Wildcard matcher against tool name for PreToolUse / PostToolUse (defaults to "*"). */
  matcher: z.string().trim().min(1).optional(),
  /** Shell command to execute; receives JSON event payload on stdin. */
  command: z.string().trim().min(1),
  /** Per-hook timeout in milliseconds (default 30_000). */
  timeoutMs: z.number().int().positive().max(600_000).optional(),
  /** For Stop hooks: max times the gate may guide the agent back into fixing failures (default 3). */
  maxRetries: z.number().int().min(0).max(10).optional(),
  /** If true, any non-zero exit or timeout blocks PreToolUse (not only exit code 2). */
  failClosed: z.boolean().optional(),
});

export const HooksFileSchema = z.object({
  PreToolUse: z.array(HookEntrySchema).optional(),
  PostToolUse: z.array(HookEntrySchema).optional(),
  Stop: z.array(HookEntrySchema).optional(),
  SessionStart: z.array(HookEntrySchema).optional(),
  PreCompact: z.array(HookEntrySchema).optional(),
});

export type HookEntry = z.infer<typeof HookEntrySchema>;
export type HooksFile = z.infer<typeof HooksFileSchema>;

export type EffectiveHooks = {
  PreToolUse: HookEntry[];
  PostToolUse: HookEntry[];
  Stop: HookEntry[];
  SessionStart: HookEntry[];
  PreCompact: HookEntry[];
  untrustedProjectHooksPath?: string;
};

export function emptyHooks(): EffectiveHooks {
  return {
    PreToolUse: [],
    PostToolUse: [],
    Stop: [],
    SessionStart: [],
    PreCompact: [],
  };
}
