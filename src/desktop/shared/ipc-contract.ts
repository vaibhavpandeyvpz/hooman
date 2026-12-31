import { z } from "zod";

/**
 * Shared IPC schemas for the main <-> preload <-> renderer boundary. Every
 * `ipcMain.handle` validates its input against these before touching the
 * filesystem or a child process, per the plan's IPC-authorization
 * requirement. The renderer never receives anything not modeled here.
 */

export const setupRequest = z.object({
  provider: z.string().min(1),
  validateOnly: z.boolean().optional(),
  azureDeployment: z.string().optional(),
  searchProvider: z
    .enum([
      "disabled",
      "brave",
      "duckduckgo",
      "exa",
      "firecrawl",
      "litellm",
      "serper",
      "tavily",
    ])
    .optional(),
  searchOptions: z.record(z.string(), z.string()).optional(),
  providerOptions: z.record(z.string(), z.string()),
});
export type SetupRequest = z.infer<typeof setupRequest>;
export type SetupStatus = {
  configured: boolean;
  providers: Array<{
    id: string;
    label: string;
    fields: Array<{
      key: string;
      label: string;
      placeholder?: string;
      sensitive?: boolean;
      required?: boolean;
    }>;
    defaults: Record<string, string>;
  }>;
};

export const openProjectRequest = z.object({ cwd: z.string().min(1) });
export type OpenProjectRequest = z.infer<typeof openProjectRequest>;

export const projectSessionRequest = z.object({
  projectId: z.string().min(1),
  sessionId: z.string().min(1),
});
export type ProjectSessionRequest = z.infer<typeof projectSessionRequest>;

export const projectOnlyRequest = z.object({ projectId: z.string().min(1) });
export type ProjectOnlyRequest = z.infer<typeof projectOnlyRequest>;

const size = {
  cols: z.int().min(2).max(1000),
  rows: z.int().min(1).max(500),
};
export const terminalRequest = z.intersection(
  projectOnlyRequest.extend({ id: z.uuid() }),
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("start"), ...size }),
    z.object({ type: z.literal("resize"), ...size }),
    z.object({ type: z.literal("input"), data: z.string().max(1048576) }),
    z.object({ type: z.literal("ack"), length: z.int().positive() }),
    z.object({ type: z.literal("kill") }),
  ]),
);
export type TerminalRequest = z.infer<typeof terminalRequest>;
export type TerminalEvent = { id: string } & (
  { data: string } | { exitCode: number }
);

export const browserRequest = z.intersection(
  projectSessionRequest,
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("navigate"), url: z.string().max(8192) }),
    z.object({ type: z.enum(["back", "forward", "reload", "close"]) }),
    z.object({
      type: z.literal("layout"),
      bounds: z
        .object({
          x: z.int().nonnegative(),
          y: z.int().nonnegative(),
          width: z.int().positive(),
          height: z.int().positive(),
        })
        .nullable(),
    }),
  ]),
);
export type BrowserRequest = z.infer<typeof browserRequest>;
export type BrowserPage = {
  url: string;
  back: boolean;
  forward: boolean;
  loading: boolean;
  design: boolean;
  error?: string;
};
export type BrowserEvent = {
  key: string;
  page?: BrowserPage;
  reveal?: boolean;
};

const MAX_ATTACHMENT_BASE64_LENGTH = 30_000_000; // ~22MB decoded, generous for a single image/file attachment

export const promptContentBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().min(1).max(50_000) }),
  z.object({
    type: z.literal("image"),
    data: z.string().min(1).max(MAX_ATTACHMENT_BASE64_LENGTH),
    mimeType: z.string().min(1),
  }),
  z.object({
    type: z.literal("resource"),
    resource: z.object({
      uri: z.string().min(1),
      mimeType: z.string().optional(),
      text: z.string().max(MAX_ATTACHMENT_BASE64_LENGTH).optional(),
      blob: z.string().max(MAX_ATTACHMENT_BASE64_LENGTH).optional(),
    }),
  }),
  // Path-backed attachment sent by reference (file or directory picked via
  // the native OS dialog) — the agent never reads its bytes, just its uri.
  z.object({
    type: z.literal("resource_link"),
    uri: z.string().min(1),
    name: z.string().min(1),
    mimeType: z.string().optional(),
    size: z.number().optional(),
  }),
]);

export const promptRequest = z.object({
  projectId: z.string().min(1),
  sessionId: z.string().min(1),
  prompt: z.array(promptContentBlockSchema).min(1).max(50),
});
export type PromptRequest = z.infer<typeof promptRequest>;

export const cancelRequest = projectSessionRequest;
export type CancelRequest = z.infer<typeof cancelRequest>;

export const stopSubagentRequest = projectSessionRequest.extend({
  id: z.string().min(1),
});

export const stopShellJobRequest = projectSessionRequest.extend({
  jobId: z.string().min(1),
});
export type StopShellJobRequest = z.infer<typeof stopShellJobRequest>;

export const resolveEditRequest = projectSessionRequest.extend({
  path: z.string().min(1),
  action: z.enum(["keep", "undo"]),
});

export const setConfigOptionRequest = z.object({
  projectId: z.string().min(1),
  sessionId: z.string().min(1),
  configId: z.string().min(1),
  value: z.union([z.string(), z.boolean()]),
});
export type SetConfigOptionRequest = z.infer<typeof setConfigOptionRequest>;

export const promptToggleRequest = z.object({
  key: z.enum(["behaviour", "communication", "execution", "guardrails"]),
  value: z.boolean(),
});
export type PromptToggleRequest = z.infer<typeof promptToggleRequest>;

export const toolToggleRequest = z.object({
  key: z.enum(["todo", "fetch", "filesystem", "shell", "sleep", "subagents"]),
  value: z.boolean(),
});
export type ToolToggleRequest = z.infer<typeof toolToggleRequest>;

export const skillsSearchRequest = z.object({ query: z.string() });
export type SkillsSearchRequest = z.infer<typeof skillsSearchRequest>;

export const skillsInstallRequest = z.object({ source: z.string().min(1) });
export type SkillsInstallRequest = z.infer<typeof skillsInstallRequest>;

export const skillsDeleteRequest = z.object({ folder: z.string().min(1) });
export type SkillsDeleteRequest = z.infer<typeof skillsDeleteRequest>;

export const acpNotificationEvent = z.object({
  projectId: z.string(),
  method: z.string(),
  params: z.unknown(),
});
export type AcpNotificationEvent = z.infer<typeof acpNotificationEvent>;
