import { z } from "zod";

export const ChannelPolicySchema = z.object({
  allowDm: z.boolean().default(false),
  allowedChannels: z.array(z.string().trim().min(1)).default([]),
  /** When true, rejects channels outside allowedChannels even if empty. */
  failClosed: z.boolean().default(true),
  redirectMessage: z.string().trim().min(1).optional(),
  mirrorSummaryToChannel: z.string().trim().min(1).optional(),
});

export const CronTriggerSchema = z.object({
  id: z.string().trim().min(1),
  /** Standard 5-field cron expression ("min hour dom month dow"). */
  schedule: z.string().trim().min(1),
  prompt: z.string().trim().min(1).optional(),
  workflow: z.string().trim().min(1).optional(),
  enabled: z.boolean().default(false),
  draftOnly: z.boolean().default(true),
  maxRunsPerWeek: z.number().int().positive().max(500).optional(),
});

export const WebhookTriggerSchema = z.object({
  id: z.string().trim().min(1),
  path: z.string().trim().min(1),
  secretEnv: z.string().trim().min(1),
  promptTemplate: z.string().trim().min(1),
});

export const DaemonProfileSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  cwd: z.string().trim().min(1).optional(),
  isolation: z.enum(["none", "worktree", "docker"]).default("none"),
  mode: z.string().trim().min(1).default("report-only"),
  model: z.string().trim().min(1).optional(),
  mcpServers: z.array(z.string().trim().min(1)).optional(),
  policyPath: z.string().trim().min(1).optional(),
  hooksPath: z.string().trim().min(1).optional(),
  dailyBudgetUsd: z.number().positive().optional(),
  channelPolicy: ChannelPolicySchema.optional(),
  triggers: z
    .object({
      cron: z.array(CronTriggerSchema).optional(),
      webhooks: z.array(WebhookTriggerSchema).optional(),
    })
    .optional(),
});

export type ChannelPolicy = z.infer<typeof ChannelPolicySchema>;
export type CronTrigger = z.infer<typeof CronTriggerSchema>;
export type WebhookTrigger = z.infer<typeof WebhookTriggerSchema>;
export type DaemonProfile = z.infer<typeof DaemonProfileSchema>;
