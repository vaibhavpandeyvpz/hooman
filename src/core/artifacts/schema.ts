import { z } from "zod";

export const ARTIFACT_TYPES = [
  "plan",
  "review",
  "report",
  "briefing",
  "meeting",
  "audit",
  "design",
] as const;

export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

export const SaveArtifactInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  type: z.enum(ARTIFACT_TYPES),
  title: z.string().trim().min(1),
  content: z.string().trim().min(1),
  sessionId: z.string().trim().min(1).optional(),
  mode: z.string().trim().min(1).optional(),
  actor: z.string().trim().min(1).optional(),
  tags: z.array(z.string().trim().min(1)).default([]),
});

export type SaveArtifactInput = z.input<typeof SaveArtifactInputSchema>;

export type WorkflowArtifact = {
  id: string;
  type: ArtifactType;
  title: string;
  filePath: string;
  sessionId?: string;
  mode?: string;
  actor?: string;
  tags: string[];
  preview: string;
  createdAt: string;
};
