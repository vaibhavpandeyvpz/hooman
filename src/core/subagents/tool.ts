import {
  Agent,
  tool,
  type InterventionHandler,
  type Tool,
  type ToolContext,
} from "@strands-agents/sdk";
import type { BaseModelConfig, Model } from "@strands-agents/sdk";
import { z } from "zod";
import type { ModelTier } from "../config.js";
import { createHooksInterventions } from "../hooks/index.js";
import { createPolicyIntervention } from "../policy/index.js";
import { getModeState } from "../state/session-mode.js";
import type { ResolvedLlmInputModality } from "../utils/model-metadata.js";
import type { ResolvedLlmMetadata } from "../utils/metadata.js";
import { toAdditiveUsage } from "../utils/usage.js";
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
export const LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME = "launch_subagents_parallel";

const READ_ONLY_SESSION_MODES = new Set(["ask", "review", "report-only"]);
const DEFAULT_PARALLEL_CONCURRENCY = 3;
const MAX_PARALLEL_CONCURRENCY = 6;

const LaunchSubagentBaseSchema = z.object({
  query: z.string().trim().min(1),
});

type CreateSubagentToolsOptions = {
  parent: string;
  registry: SubagentRegistry;
  tools: readonly Tool[];
  /** Configured LLM names (`config.llms[].name`) offered as the optional `model` arg. */
  modelNames: readonly string[];
  /** Create a model; omit `name` to use the session's current model. */
  createModel: (name?: string) => Model<BaseModelConfig>;
  /** Resolve a semantic model tier (`fast`, `balanced`, `deep`, etc.) to a configured LLM name. */
  resolveTierModel?: (tier: ModelTier) => string | undefined;
  /** Resolve input modality for a named (or current) model. */
  resolveModality: (
    name?: string,
  ) => Promise<ResolvedLlmInputModality | null | undefined>;
  /** Resolve billing metadata for a named (or current) model. */
  resolveMetadata: (name?: string) => Promise<ResolvedLlmMetadata | null>;
  /** Interventions inherited by write-capable subagents (approvals, etc.). */
  interventions?: readonly InterventionHandler[];
};

function readAppStateString(context: ToolContext, key: "userId" | "sessionId") {
  const value = context.agent.appState.get(key);
  return typeof value === "string" && value.trim() ? value : undefined;
}

function extractText(response: unknown): string {
  const value = response as {
    lastMessage?: { content?: unknown[] };
    message?: { content?: unknown[] };
  };
  const blocks = value.lastMessage?.content ?? value.message?.content ?? [];
  return blocks
    .map((block) => {
      if (!block || typeof block !== "object") {
        return "";
      }
      const text = (block as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}

function selectTools(
  kind: SubagentKindDefinition,
  tools: readonly Tool[],
): readonly Tool[] {
  const byName = new Map<string, Tool>();
  for (const entry of tools) {
    byName.set(entry.name, entry);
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
        "Optional configured model name. When omitted, uses the subagent's modelTier or the current session model.",
      ),
  });
}

function kindCatalog(registry: SubagentRegistry): string {
  return registry.kinds
    .map((kind) => {
      const flags = [
        kind.readOnly ? "read-only" : "write-capable",
        ...(kind.modelTier ? [`tier:${kind.modelTier}`] : []),
      ].join(", ");
      return `- ${kind.id} (${flags}): ${kind.description}`;
    })
    .join("\n");
}

async function runSingleSubagent(
  options: CreateSubagentToolsOptions,
  baseTools: readonly Tool[],
  input: { kind: string; query: string; model?: string },
  context: ToolContext,
): Promise<{ ok: boolean; output: string }> {
  const kind = options.registry.byId.get(input.kind);
  if (!kind) {
    return { ok: false, output: `Unknown subagent kind '${input.kind}'.` };
  }

  const parentMode = getModeState(context.agent).mode;
  if (!kind.readOnly && READ_ONLY_SESSION_MODES.has(parentMode)) {
    return {
      ok: false,
      output: `Cannot launch write-capable subagent '${kind.id}' while in read-only '${parentMode}' mode.`,
    };
  }

  try {
    const explicitModel = input.model?.trim() || undefined;
    const tieredModel =
      !explicitModel && kind.modelTier
        ? options.resolveTierModel?.(kind.modelTier)
        : undefined;
    const modelName = explicitModel ?? tieredModel;
    const modality =
      (await options.resolveModality(modelName)) ??
      (modelName ? null : getLlmModality(context.agent));

    const childInterventions: InterventionHandler[] = kind.readOnly
      ? [createPolicyIntervention()]
      : [
          createPolicyIntervention(),
          ...createHooksInterventions(),
          ...(options.interventions ?? []),
        ];

    const child = new Agent({
      name: `${options.parent}-${kind.id}`,
      systemPrompt: kind.instructions,
      model: options.createModel(modelName),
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
      interventions: childInterventions,
      tools: [...selectTools(kind, baseTools)],
      printer: false,
    });
    if (modality) {
      setLlmModality(child, modality);
    }
    const response = context.agent.cancelSignal
      ? await child.invoke(input.query, {
          cancelSignal: context.agent.cancelSignal,
        })
      : await child.invoke(input.query);
    const usage = response.metrics?.accumulatedUsage;
    if (usage && usage.totalTokens > 0) {
      await emitSubagentUsage(context.agent, {
        kind: kind.id,
        ...(modelName ? { modelName } : {}),
        usage: toAdditiveUsage(usage, child.model),
        metadata: await options.resolveMetadata(modelName),
      });
    }
    return { ok: true, output: extractText(response) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      output: `Subagent '${kind.id}' failed: ${detail}`,
    };
  }
}

export function createSubagentTools(
  options: CreateSubagentToolsOptions,
): Tool[] {
  const kindIds = options.registry.kinds.map((kind) => kind.id);
  if (kindIds.length === 0) {
    return [];
  }
  const baseTools = options.tools.filter(
    (entry) =>
      entry.name !== LAUNCH_SUBAGENT_TOOL_NAME &&
      entry.name !== LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME,
  );
  const inputSchema = buildInputSchema(kindIds, options.modelNames);
  const parallelInputSchema = z.object({
    tasks: z
      .array(inputSchema)
      .min(1)
      .max(12)
      .describe("Independent subagent tasks to execute concurrently."),
    maxConcurrency: z
      .number()
      .int()
      .min(1)
      .max(MAX_PARALLEL_CONCURRENCY)
      .optional()
      .describe(
        `Maximum concurrent subagents (default ${DEFAULT_PARALLEL_CONCURRENCY}, max ${MAX_PARALLEL_CONCURRENCY}).`,
      ),
  });

  const catalog = kindCatalog(options.registry);
  const description = [
    "Delegate a focused task to a specialized subagent (read-only or custom write-capable).",
    "Pass `kind` to select the specialist; optionally pass `model` (a configured LLM name) to override the subagent tier or session model.",
    "For design-review: pass every reviews/*.png path in the query and require binary reads — do not skip after export_design format:images.",
    "Kinds:",
    catalog,
  ].join("\n");

  const parallelDescription = [
    "Delegate multiple independent subagent tasks concurrently in bounded parallel batches.",
    "Ideal for simultaneous code review, safety audit, research, or multi-perspective analysis.",
    "Kinds:",
    catalog,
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
        const result = await runSingleSubagent(
          options,
          baseTools,
          input,
          context,
        );
        return result.output;
      },
    }),
    tool({
      name: LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME,
      description: parallelDescription,
      inputSchema: parallelInputSchema,
      callback: async (
        input: {
          tasks: Array<{ kind: string; query: string; model?: string }>;
          maxConcurrency?: number;
        },
        context?: ToolContext,
      ) => {
        if (!context) {
          throw new Error(
            `${LAUNCH_SUBAGENTS_PARALLEL_TOOL_NAME} requires execution context.`,
          );
        }
        const concurrency = Math.min(
          Math.max(1, input.maxConcurrency ?? DEFAULT_PARALLEL_CONCURRENCY),
          MAX_PARALLEL_CONCURRENCY,
        );
        const results: Array<{
          index: number;
          kind: string;
          ok: boolean;
          output: string;
        }> = new Array(input.tasks.length);

        let cursor = 0;
        const worker = async () => {
          while (cursor < input.tasks.length) {
            const index = cursor++;
            const task = input.tasks[index];
            if (!task) {
              continue;
            }
            const res = await runSingleSubagent(
              options,
              baseTools,
              task,
              context,
            );
            results[index] = {
              index,
              kind: task.kind,
              ok: res.ok,
              output: res.output,
            };
          }
        };

        await Promise.all(
          Array.from(
            { length: Math.min(concurrency, input.tasks.length) },
            () => worker(),
          ),
        );

        return results
          .map(
            (entry) =>
              `### Task ${entry.index + 1} (${entry.kind}) — ${entry.ok ? "ok" : "failed"}\n\n${entry.output}`,
          )
          .join("\n\n---\n\n");
      },
    }),
  ];
}
