import { z } from "zod";

export const OrgPersonSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  role: z.string().trim().min(1),
  channelIds: z.array(z.string().trim().min(1)).default([]),
  scopes: z.array(z.string().trim().min(1)).default([]),
  canApprove: z.boolean().default(false),
});

export const PeopleDirectorySchema = z.object({
  members: z.array(OrgPersonSchema).default([]),
});

export const OrgTopicSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  owners: z.array(z.string().trim().min(1)).default([]),
  requiredScopes: z.array(z.string().trim().min(1)).default([]),
});

export const TopicTaxonomySchema = z.object({
  topics: z.array(OrgTopicSchema).default([]),
});

export type OrgPerson = z.infer<typeof OrgPersonSchema>;
export type PeopleDirectory = z.infer<typeof PeopleDirectorySchema>;
export type OrgTopic = z.infer<typeof OrgTopicSchema>;
export type TopicTaxonomy = z.infer<typeof TopicTaxonomySchema>;
