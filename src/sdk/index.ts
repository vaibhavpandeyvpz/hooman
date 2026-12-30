/// <reference lib="esnext.disposable" preserve="true" />
import type { z } from "zod";
import type {
  AskUserBackend,
  ToolApprovalRequest,
  ToolApprovalResult,
} from "../core/interaction.js";
import type { PromptDeadline } from "../core/approvals/prompt-deadline.js";
import type { ConfigInput } from "../core/config.js";
import type { ReasoningEffort } from "../core/models/types.js";
import type { KnownSessionMode } from "../core/modes/schema.js";
import type { McpTransport } from "../core/mcp/types.js";

export { z } from "zod";
export { LlmProvider } from "../core/models/types.js";
export type { ConfigInput, ReasoningEffort, KnownSessionMode, McpTransport };

export interface HoomanSkill {
  name: string;
  description: string;
  instructions: string;
}

export type {
  AskUserBackend,
  ToolApprovalRequest,
  ToolApprovalResult,
  PromptDeadline,
};
export type { AskUserRequest, AskUserResponse } from "../core/interaction.js";

export type ApproveTool = (
  request: ToolApprovalRequest,
  deadline: PromptDeadline,
) => boolean | ToolApprovalResult | Promise<boolean | ToolApprovalResult>;

/** Optional integrations for interactive hosts. All are off by default. */
export interface HoomanHost {
  print?: boolean;
  desktopNotifications?: () => boolean;
  questions?: AskUserBackend;
  openBrowser?: (url: string) => Promise<void>;
  onToolStart?: (id: string, name: string) => void;
  onToolEnd?: (id: string, success: boolean) => void;
}

export interface ToolContext {
  cwd: string;
  sessionId: string;
  signal: AbortSignal;
}

export type ToolOutput =
  | string
  | number
  | boolean
  | null
  | ToolOutput[]
  | { [key: string]: ToolOutput };

export interface HoomanTool<Schema extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  inputSchema: Schema;
  execute(
    input: z.output<Schema>,
    context: ToolContext,
  ): ToolOutput | Promise<ToolOutput>;
}

/** Infer the validated argument type from a tool's Zod schema. */
export function defineTool<Schema extends z.ZodType>(
  definition: HoomanTool<Schema>,
): HoomanTool<Schema> {
  return definition;
}

export interface HoomanOptions {
  /** Project directory. Defaults to the caller's current directory. */
  cwd?: string;
  /** Resume a project session, or start one with this ID. Defaults to a new UUID. */
  sessionId?: string;
  /** In-memory overrides of top-level Hooman config fields. */
  config?: Partial<ConfigInput>;
  /** Name of a configured model. Does not change the saved default. */
  model?: string;
  effort?: ReasoningEffort;
  mode?: KnownSessionMode;
  /** Appended to Hooman’s instructions on every turn. */
  instructions?: string;
  /** Additional tools for agent mode. Names must be unique. */
  tools?: readonly HoomanTool[];
  /** Session servers override profile servers of the same name. */
  mcpServers?: Readonly<Record<string, McpTransport>>;
  /** Trusted local Agent Plugin directories, relative to cwd or absolute. */
  plugins?: readonly string[];
  /** Inline skills, SKILL.md files or individual skill directories. */
  skills?: readonly (string | HoomanSkill)[];
  /** Called when Hooman would prompt. Return true to allow once. */
  approve?: ApproveTool;
  /** Skip discretionary permission prompts for this session. Defaults to false. */
  yolo?: boolean;
  host?: HoomanHost;
}

export interface StreamOptions {
  signal?: AbortSignal;
  limits?: { turns?: number; outputTokens?: number; totalTokens?: number };
}

export interface RunOptions extends StreamOptions {
  /** Use the prompt as a goal and evaluate the answer with Hooman’s goal judge. */
  goal?: boolean;
  onGoalProgress?: (message: string) => void | Promise<void>;
}

export interface HoomanResult {
  sessionId: string;
  /** Final assistant answer, excluding intermediate tool turns. */
  text: string;
  stopReason: string;
  goalMet?: boolean;
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
}

export type HoomanEvent =
  | { type: "text"; text: string }
  | { type: "tool-start"; id: string; name: string; input: unknown }
  | { type: "tool-end"; id: string; name: string; success: boolean }
  | { type: "done"; result: HoomanResult };

export interface Hooman extends AsyncDisposable {
  readonly sessionId: string;
  run(prompt: string, options?: RunOptions): Promise<HoomanResult>;
  stream(prompt: string, options?: StreamOptions): AsyncIterable<HoomanEvent>;
  /** Cancel any unfinished turn and release the model and MCP connections. */
  close(): Promise<void>;
}

/** Open a multi-turn coding session. Call close() when finished. */
export async function create(options: HoomanOptions = {}): Promise<Hooman> {
  const { openSession } = await import("./session.js");
  return openSession(options);
}

/** Run one prompt and release the session even when the turn fails. */
export async function exec(
  prompt: string,
  options: HoomanOptions & RunOptions = {},
): Promise<HoomanResult> {
  const { signal, limits, goal, onGoalProgress, ...session } = options;
  signal?.throwIfAborted();
  if (!prompt.trim()) throw new Error("Provide a non-empty prompt.");
  const hooman = await create(session);
  try {
    return await hooman.run(prompt, { signal, limits, goal, onGoalProgress });
  } finally {
    await hooman.close();
  }
}
