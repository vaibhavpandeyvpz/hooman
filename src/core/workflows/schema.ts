import { z } from "zod";
import { ARTIFACT_TYPES } from "../artifacts/schema.js";

const ShellStepSchema = z.object({
  id: z.string().trim().min(1),
  type: z.literal("shell"),
  command: z.string().trim().min(1),
  continueOnError: z.boolean().optional(),
  when: z.string().trim().min(1).optional(),
});

const AgentStepSchema = z.object({
  id: z.string().trim().min(1),
  type: z.literal("agent"),
  prompt: z.string().trim().min(1),
  mode: z.string().trim().min(1).optional(),
  continueOnError: z.boolean().optional(),
  when: z.string().trim().min(1).optional(),
});

const ParallelTaskSchema = z.object({
  kind: z.string().trim().min(1),
  query: z.string().trim().min(1),
});

const ParallelStepSchema = z.object({
  id: z.string().trim().min(1),
  type: z.literal("parallel"),
  tasks: z.array(ParallelTaskSchema).min(1),
  continueOnError: z.boolean().optional(),
  when: z.string().trim().min(1).optional(),
});

const ApprovalStepSchema = z.object({
  id: z.string().trim().min(1),
  type: z.literal("approval"),
  prompt: z.string().trim().min(1),
  when: z.string().trim().min(1).optional(),
});

const ArtifactStepSchema = z.object({
  id: z.string().trim().min(1),
  type: z.literal("artifact"),
  artifactType: z.enum(ARTIFACT_TYPES),
  title: z.string().trim().min(1),
  content: z.string().trim().min(1),
  when: z.string().trim().min(1).optional(),
});

export const WorkflowStepSchema = z.discriminatedUnion("type", [
  ShellStepSchema,
  AgentStepSchema,
  ParallelStepSchema,
  ApprovalStepSchema,
  ArtifactStepSchema,
]);

export const WorkflowDefinitionSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  vars: z.record(z.string(), z.string()).optional(),
  steps: z.array(WorkflowStepSchema).min(1),
});

export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;
export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;
