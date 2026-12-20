import {
  ContextWindowOverflowError,
  Model,
  ModelError,
} from "@strands-agents/sdk";
import type {
  BaseModelConfig,
  ContentBlock,
  Message,
  StreamOptions,
  SystemPrompt,
  ToolSpec,
} from "@strands-agents/sdk";
import {
  ModelContentBlockDeltaEvent,
  ModelContentBlockStartEvent,
  ModelContentBlockStopEvent,
  ModelMessageStartEvent,
  ModelMessageStopEvent,
  ModelMetadataEvent,
} from "@strands-agents/sdk";
import type { ModelStreamEvent } from "@strands-agents/sdk";
import type { ToolResultBlock, ToolUseBlock } from "@strands-agents/sdk";
import type {
  ChatHistoryItem,
  ChatModelFunctionCall,
  ChatModelFunctions,
  ChatModelResponse,
  Llama,
  LlamaChat,
  LlamaContext,
  LlamaModel,
} from "node-llama-cpp";
import { jsonSchemaToGbnf, pruneOptionalNulls } from "./gbnf-schema.js";
import { resolveModelFile } from "./resolve-model.js";
import { addWindowsCudaRuntime } from "./windows-cuda.js";
import type { LlamaCppRuntimeOptions } from "../types.js";
import { markTotalInclusiveInputUsage } from "../../utils/usage.js";

export interface LlamaCppModelConfig
  extends BaseModelConfig, LlamaCppRuntimeOptions {
  /**
   * Model spec: local `.gguf` path, `owner/repo` Hugging Face repo (GGUF file
   * auto-detected), or `owner/repo/path/to/file.gguf`.
   */
  modelId?: string;
  /** Hugging Face access token for gated/private repos (falls back to `HF_TOKEN`). */
  hfToken?: string;
  /** GPU backend forwarded to `getLlama` (default `"auto"`). `false` = CPU only. */
  gpu?: "auto" | "metal" | "cuda" | "vulkan" | false;
  /** Context size in tokens (default: adapted to the model and free VRAM/RAM). */
  context?: number;
  /**
   * Whether turns may reuse the context sequence's KV state evaluated by a
   * previous turn (default `true`). `false` clears the sequence before each
   * generation, re-prefilling the full conversation from scratch.
   */
  promptCache?: boolean;
  /**
   * Thinking controls. Presence enables reasoning: the resolved chat wrapper is
   * configured to allow thought segments (Qwen `thoughts: "auto"`, Gemma 4
   * `reasoning: true`, Harmony `reasoningEffort` mapped from `effort`). Absence
   * disables it: wrappers are told to discourage thoughts and the thought-token
   * budget is forced to `0` so stray thought segments are closed immediately.
   */
  reasoning?: { effort?: "minimal" | "low" | "medium" | "high" };
  /** Cap on thought-segment tokens while reasoning is enabled. */
  thoughtBudgetTokens?: number;
}

/**
 * Loaded llama.cpp runtimes are expensive (weights in RAM/VRAM), so share them
 * process-wide by backend, layer placement and resolved GGUF path. Keep each
 * agent's context separate so concurrent agents get independent sequences.
 */
const llamaRuntimePromises = new Map<string, Promise<Llama>>();
const loadedModelPromises = new Map<string, Promise<LlamaModel>>();

// A failed load must not poison all future sessions using the same settings.
function reuseLoad<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const pending = load().catch((error) => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, pending);
  return pending;
}

function extractSystemText(system?: SystemPrompt): string | undefined {
  if (system === undefined) {
    return undefined;
  }
  if (typeof system === "string") {
    return system;
  }
  const parts: string[] = [];
  for (const block of system) {
    if (block.type === "textBlock") {
      parts.push(block.text);
    }
  }
  const joined = parts.join("\n").trim();
  return joined.length > 0 ? joined : undefined;
}

function contentBlockToText(block: ContentBlock): string | undefined {
  if (block.type === "textBlock") {
    return block.text;
  }
  if (block.type === "imageBlock") {
    return "(llama.cpp: image content is not supported by this provider)";
  }
  if (block.type === "videoBlock" || block.type === "documentBlock") {
    return `(llama.cpp: ${block.type} content is not supported by this provider)`;
  }
  return undefined;
}

function toolResultToText(block: ToolResultBlock): string {
  const parts: string[] = [];
  for (const c of block.content) {
    if (c.type === "textBlock") {
      parts.push(c.text);
    } else if (c.type === "jsonBlock") {
      parts.push(JSON.stringify(c.json));
    } else if (c.type === "imageBlock") {
      parts.push("(llama.cpp: image tool results are not supported)");
    }
  }
  const joined = parts.join("\n");
  if (joined.length > 0) {
    return joined;
  }
  return block.status === "error" ? "(tool error)" : "";
}

/**
 * Convert Strands conversation history to node-llama-cpp `ChatHistoryItem[]`.
 * Tool calls are paired with their results (`ChatModelFunctionCall` requires
 * both) by `toolUseId`: the toolUse blocks live on assistant messages and the
 * matching toolResult blocks on the following user message, so results are
 * folded back into the preceding model response.
 */
function strandsMessagesToHistory(
  messages: Message[],
  systemText: string | undefined,
): ChatHistoryItem[] {
  const history: ChatHistoryItem[] = [];
  if (systemText) {
    history.push({ type: "system", text: systemText });
  }
  const pendingToolUses = new Map<string, ToolUseBlock>();

  const lastModelResponse = (): ChatModelResponse => {
    const last = history.at(-1);
    if (last?.type === "model") {
      return last;
    }
    const created: ChatModelResponse = { type: "model", response: [] };
    history.push(created);
    return created;
  };

  const pushUserText = (text: string) => {
    const last = history.at(-1);
    if (last?.type === "user") {
      last.text = last.text.length > 0 ? `${last.text}\n${text}` : text;
    } else {
      history.push({ type: "user", text });
    }
  };

  for (const msg of messages) {
    for (const block of msg.content) {
      if (msg.role === "assistant") {
        if (block.type === "toolUseBlock") {
          const b = block as ToolUseBlock;
          pendingToolUses.set(b.toolUseId, b);
          continue;
        }
        if (block.type === "reasoningBlock") {
          // Prior turns' chain of thought is not replayed into the context.
          continue;
        }
        const text = contentBlockToText(block);
        if (text !== undefined && text.length > 0) {
          lastModelResponse().response.push(text);
        }
        continue;
      }
      // user role
      if (block.type === "toolResultBlock") {
        const b = block as ToolResultBlock;
        const use = pendingToolUses.get(b.toolUseId);
        pendingToolUses.delete(b.toolUseId);
        const call: ChatModelFunctionCall = {
          type: "functionCall",
          name: use?.name ?? b.toolUseId,
          params: use?.input ?? {},
          result: toolResultToText(b),
        };
        const model = lastModelResponse();
        if (
          model.response.filter((item) => typeof item !== "string").length === 0
        ) {
          call.startsNewChunk = true;
        }
        model.response.push(call);
        continue;
      }
      const text = contentBlockToText(block);
      if (text !== undefined && text.length > 0) {
        pushUserText(text);
      }
    }
  }
  return history;
}

/**
 * Convert Strands tool specs to node-llama-cpp function definitions. Tool
 * inputSchemas are standard JSON Schema (Strands emits them via
 * `z.toJSONSchema`), while node-llama-cpp only accepts its GBNF subset —
 * passing e.g. `anyOf` through unconverted fails generation with
 * `Unknown immutable type undefined`. See `gbnf-schema.ts`.
 */
function strandsToolsToFunctions(
  toolSpecs: ToolSpec[] | undefined,
): ChatModelFunctions | undefined {
  if (!toolSpecs?.length) {
    return undefined;
  }
  const functions: Record<string, { description?: string; params?: object }> =
    {};
  for (const spec of toolSpecs) {
    functions[spec.name] = {
      ...(spec.description ? { description: spec.description } : {}),
      ...(spec.inputSchema
        ? { params: jsonSchemaToGbnf(spec.inputSchema) }
        : {}),
    };
  }
  return functions as ChatModelFunctions;
}

/** Strands {@link Model} backed by in-process llama.cpp via `node-llama-cpp`. */
export class StrandsLlamaCppModel extends Model<LlamaCppModelConfig> {
  private config: LlamaCppModelConfig;
  private chatPromise: Promise<LlamaChat> | undefined;
  private releasing = Promise.resolve();
  private allocatedTokens?: number;

  constructor(config: LlamaCppModelConfig) {
    super();
    this.config = { ...config };
    markTotalInclusiveInputUsage(this);
  }

  updateConfig(modelConfig: LlamaCppModelConfig): void {
    const chatKey = (c: LlamaCppModelConfig) =>
      JSON.stringify([
        c.modelId,
        c.gpu,
        c.gpuLayers,
        c.flashAttention,
        c.context,
        c.reasoning ?? null,
      ]);
    const before = chatKey(this.config);
    this.config = { ...this.config, ...modelConfig };
    if (chatKey(this.config) !== before) {
      // The chat wrapper bakes in reasoning settings and the context bakes in
      // its size, so drop the lazily-built chat/context and rebuild on the
      // next stream call (loaded weights are cached process-wide).
      void this.releaseContext();
    }
  }

  getConfig(): LlamaCppModelConfig {
    const config = { ...this.config };
    if (this.allocatedTokens !== undefined) {
      config.contextWindowLimit = Math.min(
        config.contextWindowLimit ?? Infinity,
        this.allocatedTokens,
      );
    }
    return config;
  }

  /** Free the sequence and native buffers while leaving shared weights loaded. */
  releaseContext(): Promise<void> {
    const pending = this.chatPromise;
    if (!pending) return this.releasing;
    this.chatPromise = undefined;
    this.allocatedTokens = undefined;
    this.releasing = pending
      .then((chat) => chat.context.dispose())
      .catch(() => undefined);
    return this.releasing;
  }

  private getChat(): Promise<LlamaChat> {
    if (this.chatPromise) return this.chatPromise;
    const pending = this.initChat(this.config);
    this.chatPromise = pending;
    pending.then(
      (chat) => {
        if (this.chatPromise === pending)
          this.allocatedTokens = chat.context.contextSize;
      },
      () => {
        if (this.chatPromise === pending) this.chatPromise = undefined;
      },
    );
    return pending;
  }

  /** The title plugin runs this before the turn takes ownership of the sequence. */
  async generateTitle(
    system: string,
    prompt: string,
    timeoutMs: number,
  ): Promise<string> {
    const chat = await this.getChat();
    const { LlamaChat, resolveChatWrapper } = await import("node-llama-cpp");
    // A separate wrapper lets us disable thinking without changing the chat's
    // template or allocating another context. The sequence belongs to the chat.
    const title = new LlamaChat({
      contextSequence: chat.sequence,
      chatWrapper: resolveChatWrapper(chat.model, {
        customWrapperSettings: {
          qwen: { thoughts: "discourage" },
          gemma4: { reasoning: false },
          harmony: { reasoningEffort: "low" },
        },
      }),
    });
    try {
      const result = await title.generateResponse(
        [
          { type: "system", text: system },
          { type: "user", text: prompt },
          { type: "model", response: [] },
        ],
        {
          signal: AbortSignal.timeout(timeoutMs),
          budgets: { thoughtTokens: 0 },
          maxTokens: Math.min(64, this.config.maxTokens ?? 64),
        },
      );
      return result.response;
    } finally {
      title.dispose({ disposeSequence: false });
    }
  }

  private async initChat(config: LlamaCppModelConfig): Promise<LlamaChat> {
    await this.releasing;
    const {
      modelId,
      gpu = "auto",
      gpuLayers,
      flashAttention,
      context: requested,
    } = config;
    if (!modelId) {
      throw new ModelError("llama.cpp model is not configured");
    }
    if (
      process.platform === "win32" &&
      process.arch === "x64" &&
      (gpu === "auto" || gpu === "cuda")
    ) {
      addWindowsCudaRuntime();
    }
    const {
      getLlama,
      LlamaChat,
      LlamaLogLevel,
      resolveChatWrapper,
      InsufficientMemoryError,
    } = await import("node-llama-cpp");
    const modelPath = await resolveModelFile(modelId, config.hfToken);
    const llama = await reuseLoad(
      llamaRuntimePromises,
      JSON.stringify(gpu),
      () => getLlama({ gpu, logLevel: LlamaLogLevel.error }),
    );
    const model = await reuseLoad(
      loadedModelPromises,
      JSON.stringify([modelPath, gpu, gpuLayers]),
      () => llama.loadModel({ modelPath, gpuLayers }),
    );
    // Reasoning on/off lives in the chat template, so resolve the wrapper
    // explicitly (same auto-detection LlamaChat would do) with per-wrapper
    // thinking settings derived from the shared `reasoning` option.
    const reasoningEnabled = config.reasoning !== undefined;
    const effort = config.reasoning?.effort;
    const harmonyEffort =
      effort === "high" || effort === "medium" ? effort : "low";
    const chatWrapper = resolveChatWrapper(model, {
      customWrapperSettings: {
        qwen: { thoughts: reasoningEnabled ? "auto" : "discourage" },
        gemma4: { reasoning: reasoningEnabled },
        harmony: {
          reasoningEffort: reasoningEnabled ? harmonyEffort : "low",
        },
      },
    });
    let context: LlamaContext;
    try {
      context = await model.createContext({
        contextSize: requested,
        flashAttention,
      });
    } catch (error) {
      // Numeric sizes disable node-llama-cpp's automatic shrink retries.
      // Give large presets a bounded retry if the full window cannot fit.
      const min = 8192;
      if (
        requested === undefined ||
        requested <= min ||
        !(
          error instanceof InsufficientMemoryError ||
          (error instanceof Error &&
            error.message === "Failed to create context")
        )
      ) {
        throw error;
      }
      context = await model.createContext({
        // A smaller batch can free enough scratch space for the full window.
        // Let the binding shrink it only if it still cannot fit.
        contextSize: { min, max: requested },
        batchSize: 128,
        failedCreationRemedy: { autoContextSizeShrink: 0.5 },
        flashAttention,
      });
    }
    try {
      return new LlamaChat({
        contextSequence: context.getSequence(),
        chatWrapper,
      });
    } catch (error) {
      await context.dispose();
      throw error;
    }
  }

  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    let chat: LlamaChat;
    try {
      chat = await this.getChat();
    } catch (e) {
      if (e instanceof ModelError) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new ModelError(`llama.cpp initialization failed: ${msg}`, {
        cause: e,
      });
    }

    if (this.config.promptCache === false) {
      // Drop the sequence's evaluated KV state so this turn prefills the
      // full conversation from scratch instead of reusing the prior
      // turn's prefix.
      await chat.sequence.clearHistory();
    }

    const systemText = extractSystemText(options?.systemPrompt);
    const history = strandsMessagesToHistory(messages, systemText);
    const userTurn = history.at(-1)?.type === "user";
    if (userTurn) {
      history.push({ type: "model", response: [] });
    }
    const functions = strandsToolsToFunctions(options?.toolSpecs);
    const originalSchemas = new Map(
      (options?.toolSpecs ?? []).map((spec) => [spec.name, spec.inputSchema]),
    );

    yield new ModelMessageStartEvent({
      type: "modelMessageStartEvent",
      role: "assistant",
    });

    const queue: ModelStreamEvent[] = [];
    let wake: (() => void) | undefined;
    const push = (event: ModelStreamEvent) => {
      queue.push(event);
      wake?.();
    };

    let textBlockOpen = false;
    let reasoningBlockOpen = false;
    const closeOpenBlocks = () => {
      if (reasoningBlockOpen) {
        push(
          new ModelContentBlockStopEvent({
            type: "modelContentBlockStopEvent",
          }),
        );
        reasoningBlockOpen = false;
      }
      if (textBlockOpen) {
        push(
          new ModelContentBlockStopEvent({
            type: "modelContentBlockStopEvent",
          }),
        );
        textBlockOpen = false;
      }
    };

    const meterBefore = {
      input: chat.sequence.tokenMeter.usedInputTokens,
      output: chat.sequence.tokenMeter.usedOutputTokens,
    };

    // Hybrid models cannot rewind to an arbitrary token. The SDK moves its
    // injected instructions to the newest user message on every turn, so the
    // wrapper's checkpoint *after* that message is too late for prefix reuse.
    // Preload through the previous turn with the same tool definitions.
    if (
      userTurn &&
      history.length > 2 &&
      this.config.promptCache !== false &&
      chat.sequence.needsCheckpoints
    ) {
      try {
        await chat.loadChatAndCompleteUserMessage(history.slice(0, -2), {
          functions,
          maxTokens: 0,
          signal: options?.cancelSignal,
        });
        await chat.sequence.takeCheckpoint();
      } catch {
        // Some templates cannot render an unfinished user message. The
        // regular generation path can still render the complete conversation.
        options?.cancelSignal?.throwIfAborted();
      }
    }

    // Budget 0 closes any thought segment as soon as it opens, covering models
    // whose template ignores the wrapper's discourage setting (e.g. DeepSeek
    // R1 distills that always think).
    const thoughtBudget =
      this.config.reasoning === undefined ? 0 : this.config.thoughtBudgetTokens;

    let done = false;
    let failure: unknown;
    const generation = chat
      .generateResponse(history, {
        ...(functions ? { functions } : {}),
        ...(this.config.maxTokens !== undefined
          ? { maxTokens: this.config.maxTokens }
          : {}),
        ...(this.config.temperature !== undefined
          ? { temperature: this.config.temperature }
          : {}),
        ...(this.config.topP !== undefined ? { topP: this.config.topP } : {}),
        ...(thoughtBudget !== undefined
          ? { budgets: { thoughtTokens: thoughtBudget } }
          : {}),
        onResponseChunk: (chunk) => {
          if (chunk.type === "segment") {
            if (chunk.segmentType !== "thought" || chunk.text.length === 0) {
              return;
            }
            if (textBlockOpen) {
              push(
                new ModelContentBlockStopEvent({
                  type: "modelContentBlockStopEvent",
                }),
              );
              textBlockOpen = false;
            }
            if (!reasoningBlockOpen) {
              push(
                new ModelContentBlockStartEvent({
                  type: "modelContentBlockStartEvent",
                }),
              );
              reasoningBlockOpen = true;
            }
            push(
              new ModelContentBlockDeltaEvent({
                type: "modelContentBlockDeltaEvent",
                delta: { type: "reasoningContentDelta", text: chunk.text },
              }),
            );
            return;
          }
          if (chunk.text.length === 0) {
            return;
          }
          if (reasoningBlockOpen) {
            push(
              new ModelContentBlockStopEvent({
                type: "modelContentBlockStopEvent",
              }),
            );
            reasoningBlockOpen = false;
          }
          if (!textBlockOpen) {
            push(
              new ModelContentBlockStartEvent({
                type: "modelContentBlockStartEvent",
              }),
            );
            textBlockOpen = true;
          }
          push(
            new ModelContentBlockDeltaEvent({
              type: "modelContentBlockDeltaEvent",
              delta: { type: "textDelta", text: chunk.text },
            }),
          );
        },
      })
      .then((res) => {
        closeOpenBlocks();

        const functionCalls = res.functionCalls ?? [];
        let toolIndex = 0;
        for (const call of functionCalls) {
          const name = call.functionName;
          const toolUseId =
            functionCalls.length > 1 ? `${name}_${toolIndex}` : name;
          toolIndex += 1;
          // Drop the `null` markers the GBNF grammar uses for optional keys
          // (see gbnf-schema.ts) so tools receive clean params.
          const params = pruneOptionalNulls(
            call.params ?? {},
            originalSchemas.get(name),
          );
          push(
            new ModelContentBlockStartEvent({
              type: "modelContentBlockStartEvent",
              start: { type: "toolUseStart", name, toolUseId },
            }),
          );
          push(
            new ModelContentBlockDeltaEvent({
              type: "modelContentBlockDeltaEvent",
              delta: {
                type: "toolUseInputDelta",
                input: JSON.stringify(params ?? {}),
              },
            }),
          );
          push(
            new ModelContentBlockStopEvent({
              type: "modelContentBlockStopEvent",
            }),
          );
        }

        const stopReason =
          functionCalls.length > 0
            ? ("toolUse" as const)
            : res.metadata.stopReason === "maxTokens"
              ? ("maxTokens" as const)
              : ("endTurn" as const);
        push(
          new ModelMessageStopEvent({
            type: "modelMessageStopEvent",
            stopReason,
          }),
        );

        const evaluatedTokens =
          chat.sequence.tokenMeter.usedInputTokens - meterBefore.input;
        const outputTokens =
          chat.sequence.tokenMeter.usedOutputTokens - meterBefore.output;
        // The native meter only counts newly evaluated tokens. Strands uses
        // the entire prompt length for compaction, including any cached prefix.
        const cacheReadInputTokens = Math.max(
          0,
          chat.sequence.nextTokenIndex - outputTokens - evaluatedTokens,
        );
        const inputTokens = evaluatedTokens + cacheReadInputTokens;
        push(
          new ModelMetadataEvent({
            type: "modelMetadataEvent",
            usage: {
              inputTokens,
              outputTokens,
              totalTokens: inputTokens + outputTokens,
              ...(cacheReadInputTokens > 0 ? { cacheReadInputTokens } : {}),
            },
          }),
        );
      })
      .catch((e: unknown) => {
        failure = e;
      })
      .finally(() => {
        done = true;
        wake?.();
      });

    while (!done || queue.length > 0) {
      if (queue.length > 0) {
        yield queue.shift()!;
        continue;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      wake = undefined;
    }
    await generation;

    if (failure !== undefined) {
      const msg = failure instanceof Error ? failure.message : String(failure);
      if (msg.toLowerCase().includes("context size")) {
        throw new ContextWindowOverflowError(msg);
      }
      throw new ModelError(`llama.cpp generation error: ${msg}`, {
        cause: failure,
      });
    }
  }
}
