import { z } from "zod";

export const PackManifestSchema = z.object({
  name: z.string().trim().min(1),
  version: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  skillsDir: z.string().trim().min(1).optional(),
  agentsDir: z.string().trim().min(1).optional(),
  workflowsDir: z.string().trim().min(1).optional(),
  profilesDir: z.string().trim().min(1).optional(),
  policyFile: z.string().trim().min(1).optional(),
  hooksFile: z.string().trim().min(1).optional(),
  workspaceTemplate: z.string().trim().min(1).optional(),
  mcpTemplate: z.string().trim().min(1).optional(),
});

export type PackManifest = z.infer<typeof PackManifestSchema>;

export type PackLockEntry = {
  name: string;
  version: string;
  source: string;
  digest: string;
  installedFiles: string[];
  installedAt: string;
};

export type PacksLockFile = {
  version: 1;
  packs: Record<string, PackLockEntry>;
};
