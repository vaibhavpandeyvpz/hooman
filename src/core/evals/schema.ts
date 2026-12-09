import { z } from "zod";

export const EvalAssertionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("contains"), value: z.string().min(1) }),
  z.object({ type: z.literal("not_contains"), value: z.string().min(1) }),
  z.object({ type: z.literal("regex"), pattern: z.string().min(1) }),
  z.object({
    type: z.literal("grounded_citation"),
    requiredMarker: z.string().min(1).optional(),
  }),
]);

export const EvalCaseSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: z.string().trim().min(1).default("general"),
  prompt: z.string().trim().min(1),
  assertions: z.array(EvalAssertionSchema).min(1),
});

export const EvalSuiteSchema = z.object({
  name: z.string().trim().min(1),
  cases: z.array(EvalCaseSchema).min(1),
});

export type EvalAssertion = z.infer<typeof EvalAssertionSchema>;
export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type EvalSuite = z.infer<typeof EvalSuiteSchema>;
