import { z } from "zod";

const label = z.string().trim().min(1).max(256);
const text = z.string().trim().min(1).max(4000);
export const entitySchema = z.object({
  kind: label,
  name: label,
  aliases: z.array(label).max(16).optional(),
});
export const assertionSchema = z.object({
  subject: entitySchema,
  predicate: label,
  target: z.union([text, entitySchema]),
  validFrom: z.iso.datetime().optional(),
  validUntil: z.iso.datetime().optional(),
});
export const sourceSchema = z.object({
  kind: label,
  locator: text,
  revision: label,
  anchor: label.optional(),
});
export const recordSchema = assertionSchema.extend({
  source: sourceSchema,
  supersedesId: label.optional(),
});
export const searchSchema = z.object({
  query: text,
  limit: z.number().int().min(1).max(50).optional(),
});
export const graphSchema = z.object({
  name: label,
  depth: z.number().int().min(1).max(3).optional(),
});
export const reviewSchema = z.object({
  id: label,
  status: z.enum(["confirmed", "rejected"]),
  reason: text,
});
export type Assertion = z.infer<typeof recordSchema>;
export type Review = z.infer<typeof reviewSchema>;
