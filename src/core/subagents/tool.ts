import {
  Agent,
  tool,
  InterventionHandler,
  InterventionActions,
  type AgentResult,
  type BeforeToolCallEvent,
  type Tool,
  type ToolContext,
} from "@strands-agents/sdk";
import type { BaseModelConfig, Model } from "@strands-agents/sdk";
import { randomUUID } from "node:crypto";
import { ContextManager } from "@strands-agents/sdk/context-manager";
import { LocalFileStorage } from "@strands-agents/sdk/storage";
import { createContextStrategies } from "../agent/context-strategies.js";
import { DEFAULT_COMPACTION, type CompactionConfig } from "../config.js";
import { offloadedContentPath } from "../utils/paths.js";
import { z } from "zod";
import { createTurnTimePlugin } from "../agent/turn-time-plugin.js";
import { hooksFor } from "../agent/command-hooks.js";
import { releaseModelContext } from "../models/index.js";
import type { ResolvedLlmInputModality } from "../utils/model-metadata.js";
import type { ResolvedLlmMetadata } from "../utils/metadata.js";
import { toAdditiveUsage } from "../utils/usage.js";
import { PrefixedMcpTool } from "../mcp/prefixed-mcp-tool.js";
import { GitignoreGuardIntervention } from "../agent/gitignore-guard-intervention.js";
import { createChatTurnSteeringIntervention } from "../agent/turn-steering.js";
import type { HoomanToolApprovalIntervention } from "../approvals/intervention.js";
import { approvalPreview } from "../approvals/presentation.js";
import { isYoloEnabled, setYoloEnabled } from "../state/yolo.js";
import { SubagentRun, listSubagents, steerSubagent } from "./runs.js";
import { emitSubagentUsage } from "./usage.js";
import {
  getLlmModality,
  LLM_MODALITY_STATE_KEY,
  setLlmModality,
} from "../state/llm-modality.js";
import {
  type SubagentKindDefinition,
  type SubagentRegistry,
} from "./registry.js";

export const LAUNCH_SUBAGENT_TOOL_NAME = "launch_subagent";

const LaunchSubagentBaseSchema = z.object({
  query: z.string().trim().min(1),
});

type CreateSubagentToolsOptions = {
  parent: string;
  approval?: HoomanToolApprovalIntervention;
  compaction?: CompactionConfig;
  registry: SubagentRegistry;
  tools: readonly Tool[];
  /** Configured LLM names (`config.llms[].name`) offered as the optional `model` arg. */
  modelNames: readonly string[];
  /** Create a model; omit `name` to use the session's current model. */
  createModel: (
    name?: string,
  ) => Model<BaseModelConfig> | Promise<Model<BaseModelConfig>>;
  /** Resolve input modality for a named (or current) model. */
  resolveModality: (
    name?: string,
  ) => Promise<ResolvedLlmInputModality | null | undefined>;
  /** Resolve billing metadata for a named (or current) model. */
  resolveMetadata: (name?: string) => Promise<ResolvedLlmMetadata | null>;
};

function readAppStateString(context: ToolContext, key: "userId" | "sessionId") {
  const value = context.agent.appState.get(key);
  return typeof value === "string" && value.trim() ? value : undefined;
}

function extractText(response: AgentResult): string {
  return response.lastMessage.content
    .flatMap((block) => {
      if (block.type === "textBlock") return [block.text];
      if (block.type === "citationsBlock")
        return block.content.map((part) => part.text);
      return [];
    })
    .join("")
    .trim();
}

function selectTools(
  kind: SubagentKindDefinition,
  tools: readonly Tool[],
): readonly Tool[] {
  const byName = new Map<string, Tool>();
  for (const tool of tools) {
    byName.set(tool.name, tool);
  }
  const selected: Tool[] = [];
  for (const name of kind.allowedTools) {
    const candidate = byName.get(name);
    if (!candidate) {
      throw new Error(
        `Subagent '${kind.id}' cannot access missing tool '${name}'.`,
      );
    }
    selected.push(candidate);
  }
  return selected;
}

// MCP annotations select candidates. They never grant permission to execute.
class InheritedMcpApproval extends InterventionHandler {
  readonly name = "hooman:subagent-mcp";
  override readonly onError = "deny" as const;
  constructor(
    private readonly parent: ToolContext["agent"],
    private readonly approval: HoomanToolApprovalIntervention,
  ) {
    super();
  }
  override async beforeToolCall(event: BeforeToolCallEvent) {
    if (!(event.tool instanceof PrefixedMcpTool))
      return InterventionActions.proceed();
    if (
      !event.tool.mcpReadOnlyHint ||
      this.parent.toolRegistry.get(event.tool.name) !== event.tool
    )
      return InterventionActions.deny(
        "This tool is no longer available from the parent agent.",
      );
    setYoloEnabled(event.agent, isYoloEnabled(this.parent));
    return this.approval.beforeToolCall(event);
  }
}

async function streamChild(
  child: Agent,
  query: string,
  run: SubagentRun,
  context: ToolContext,
) {
  const stream = child.stream(query, {
    cancelSignal: run.signal,
    invocationContext: context.invocationContext,
  });
  let next = await stream.next();
  while (!next.done) {
    const event = next.value;
    if (
      event.type === "modelStreamUpdateEvent" &&
      event.event.type === "modelContentBlockDeltaEvent"
    ) {
      const { delta } = event.event;
      if (delta.type === "textDelta") run.append("output", delta.text);
      if (delta.type === "reasoningContentDelta" && delta.text)
        run.append("thinking", delta.text);
    } else if (event.type === "beforeToolCallEvent") {
      run.append(
        "call",
        approvalPreview(event.toolUse.input, 4000),
        event.toolUse.name,
        event.toolUse.toolUseId,
      );
    } else if (event.type === "afterToolCallEvent") {
      const text = event.result.content
        .map((block) => {
          if (block.type === "textBlock") return block.text;
          if (block.type === "jsonBlock")
            return approvalPreview(block.json, 8000);
          return "[" + block.type + "]";
        })
        .join("\n");
      run.append(
        event.result.status === "error" ? "error" : "result",
        text || event.result.status,
        event.toolUse.name,
        event.toolUse.toolUseId,
      );
    }
    next = await stream.next();
  }
  return next.value;
}

function asNonEmptyEnum(values: readonly string[]): [string, ...string[]] {
  if (values.length === 0) {
    throw new Error("Expected at least one value for enum schema.");
  }
  return values as [string, ...string[]];
}

function buildInputSchema(
  kindIds: readonly string[],
  modelNames: readonly string[],
) {
  const kind = z
    .enum(asNonEmptyEnum(kindIds))
    .describe("Subagent specialist to launch.");
  if (modelNames.length === 0) {
    return LaunchSubagentBaseSchema.extend({ kind });
  }
  return LaunchSubagentBaseSchema.extend({
    kind,
    model: z
      .enum(asNonEmptyEnum(modelNames))
      .optional()
      .describe(
        "Optional configured model name. When omitted, uses the current session model.",
      ),
  });
}

function kindCatalog(registry: SubagentRegistry): string {
  return registry.kinds
    .map((kind) => `- ${kind.id} (${kind.name}) — ${kind.description}`)
    .join("\n");
}

export function createSubagentTools(
  options: CreateSubagentToolsOptions,
): Tool[] {
  const kindIds = options.registry.kinds.map((kind) => kind.id);
  if (kindIds.length === 0) {
    return [];
  }
  const baseTools = options.tools.filter(
    (entry) => entry.name !== LAUNCH_SUBAGENT_TOOL_NAME,
  );
  const inputSchema = buildInputSchema(kindIds, options.modelNames);
  const description = [
    "Start a read-only specialist in the background. Continue working. Results arrive automatically. Use steer_subagent to send updates.",
    "Pass `kind` to select the specialist; optionally pass `model` (a configured LLM name) to override the current session model.",
    "Kinds:",
    kindCatalog(options.registry),
  ].join("\n");

  return [
    tool({
      name: LAUNCH_SUBAGENT_TOOL_NAME,
      description,
      inputSchema,
      callback: async (
        input: { kind: string; query: string; model?: string },
        context?: ToolContext,
      ) => {
        if (!context) {
          throw new Error(
            `${LAUNCH_SUBAGENT_TOOL_NAME} requires execution context.`,
          );
        }
        const kind = options.registry.byId.get(input.kind);
        if (!kind) {
          return `Unknown subagent kind '${input.kind}'.`;
        }
        const modelName = input.model?.trim() || undefined;
        // Strands posts the admission and task ID on the next microtask.
        await Promise.resolve();
        const run = new SubagentRun(context, {
          name: kind.name,
          kind: kind.id,
          query: input.query,
          model: modelName,
        });
        let model: Model | undefined;
        let status: "completed" | "failed" = "failed";
        let tokens: number | undefined;
        try {
          run.signal.throwIfAborted();
          const modality =
            (await options.resolveModality(modelName)) ??
            (modelName ? null : getLlmModality(context.agent));
          run.signal.throwIfAborted();
          model = await options.createModel(modelName);
          // Delegation shares tool interventions, never root session or prompt hooks.
          const hooks = hooksFor(context.agent);
          const metadata = await options.resolveMetadata(modelName);
          if (metadata?.context)
            model.updateConfig({ contextWindowLimit: metadata.context });
          // Each delegation gets its own archive, even for concurrent calls of the same kind.
          const storage = new LocalFileStorage(
            offloadedContentPath(),
          ).namespace(`subagents/${randomUUID()}`);
          run.signal.throwIfAborted();
          const tools = [...selectTools(kind, baseTools)];
          const interventions: InterventionHandler[] = [
            createChatTurnSteeringIntervention(run.steering),
            ...(hooks ? [hooks] : []),
            new GitignoreGuardIntervention(),
          ];
          if (options.approval) {
            for (const tool of context.agent.toolRegistry.list()) {
              if (tool instanceof PrefixedMcpTool && tool.mcpReadOnlyHint)
                tools.push(tool);
            }
            interventions.push(
              new InheritedMcpApproval(
                context.agent,
                options.approval.forSubagent(),
              ),
            );
          }
          const child = new Agent({
            contextManager: new ContextManager({
              strategies: createContextStrategies(
                options.compaction ?? DEFAULT_COMPACTION,
              ),
              archive: { storage },
            }),
            name: `${options.parent}-${kind.id}`,
            systemPrompt: kind.instructions,
            plugins: [createTurnTimePlugin()],
            interventions,
            model,
            appState: {
              ...(readAppStateString(context, "userId")
                ? { userId: readAppStateString(context, "userId") }
                : {}),
              ...(readAppStateString(context, "sessionId")
                ? { sessionId: readAppStateString(context, "sessionId") }
                : {}),
              "hooman.subagentKind": kind.id,
              ...(modality ? { [LLM_MODALITY_STATE_KEY]: modality } : {}),
            },
            tools,
            printer: false,
          });
          if (modality) {
            setLlmModality(child, modality);
          }
          const response = await streamChild(child, input.query, run, context);
          const usage = response.metrics?.accumulatedUsage;
          if (usage && usage.totalTokens > 0) {
            tokens = usage.totalTokens;
            await emitSubagentUsage(context.agent, {
              kind: kind.id,
              ...(modelName ? { modelName } : {}),
              usage: toAdditiveUsage(usage, child.model),
              metadata,
            });
          }
          run.signal.throwIfAborted();
          status = "completed";
          return extractText(response);
        } catch (error) {
          if (run.signal.aborted) return `Subagent '${kind.id}' was stopped.`;
          const detail = error instanceof Error ? error.message : String(error);
          run.append("error", detail);
          return `Subagent '${kind.id}' failed: ${detail}`;
        } finally {
          run.finish(status, tokens);
          if (model) await releaseModelContext(model);
        }
      },
    }),
    tool({
      name: "list_subagents",
      description:
        "List this session's recent subagent task IDs, assignments and status. Results arrive automatically. Do not poll.",
      inputSchema: z.object({}),
      callback: (_, context) =>
        listSubagents(context!.agent).map(({ id, kind, query, status }) => ({
          id,
          kind,
          query,
          status,
        })),
    }),
    tool({
      name: "steer_subagent",
      description:
        "Send additional guidance to a running specialist at its next model or tool boundary. Use the task ID from launch_subagent or list_subagents.",
      inputSchema: z.object({
        id: z.string().min(1),
        message: z.string().trim().min(1),
      }),
      callback: ({ id, message }, context) =>
        steerSubagent(context!.agent, id, message)
          ? "Guidance queued for the running subagent."
          : "No running subagent with that ID in this session.",
    }),
  ];
}
