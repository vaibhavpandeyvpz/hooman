import { z } from "zod";

export const PolicyRuleSchema = z.object({
  /** Tool name or wildcard pattern (e.g. "shell", "edit_file", "mcp:*", "*"). */
  tool: z.string().trim().min(1),
  /** Optional resource/argument wildcard pattern (defaults to "*" — all calls to the tool). */
  pattern: z.string().trim().min(1).optional(),
  /** Optional human-readable explanation surfaced when the rule triggers. */
  reason: z.string().trim().min(1).optional(),
});

export const SecretPatternSchema = z.object({
  name: z.string().trim().min(1),
  pattern: z.string().trim().min(1),
});

export const SecretScanConfigSchema = z.object({
  enabled: z.boolean().optional(),
  blockOnMatch: z.boolean().optional(),
  customPatterns: z.array(SecretPatternSchema).optional(),
});

export const PolicyFileSchema = z.object({
  deny: z.array(PolicyRuleSchema).optional(),
  requireApproval: z.array(PolicyRuleSchema).optional(),
  secretScan: SecretScanConfigSchema.optional(),
});

export type PolicyRule = z.infer<typeof PolicyRuleSchema>;
export type SecretPattern = z.infer<typeof SecretPatternSchema>;
export type PolicyFile = z.infer<typeof PolicyFileSchema>;

export type EffectivePolicy = {
  deny: PolicyRule[];
  requireApproval: PolicyRule[];
  secretScan: {
    enabled: boolean;
    blockOnMatch: boolean;
    customPatterns: SecretPattern[];
  };
};

export function emptyPolicy(): EffectivePolicy {
  return {
    deny: [],
    requireApproval: [],
    secretScan: {
      enabled: false,
      blockOnMatch: true,
      customPatterns: [],
    },
  };
}
