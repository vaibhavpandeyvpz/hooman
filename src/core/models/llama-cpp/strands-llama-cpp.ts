import { randomUUID } from "node:crypto";
import { extractingMemory } from "../../memory/runtime.js";
import { contextPool, type ContextPool } from "./context-pool.js";
import { KvCache } from "./kv-cache.js";
import type { ModelSession } from "../index.js";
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
import {
  REASONING_BUDGET_TOKENS,
  type ReasoningEffort,
  type LlamaCppRuntimeOptions,
} from "../types.js";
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
   * Only `true` enables live KV reuse and project-local snapshots. When
   * omitted or false, each turn prefills the full conversation.
   */
  promptCache?: boolean;
  /** Runtime selection for this session. Omission disables thinking. */
  effort?: ReasoningEffort;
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
  dynamicTrailingBlocks = 0,
) {
  let stableUserText = "";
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
      return last.text;
    }
    history.push({ type: "user", text });
    return text;
  };

  for (const msg of messages) {
    let firstResult = true;
    for (const [index, block] of msg.content.entries()) {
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
        // Calls in the same reply are parallel. A later reply must see the
        // previous results before it issues another call, even without text.
        if (firstResult) call.startsNewChunk = true;
        firstResult = false;
        lastModelResponse().response.push(call);
        continue;
      }
      const text = contentBlockToText(block);
      if (text !== undefined && text.length > 0) {
        const userText = pushUserText(text);
        if (
          msg === messages.at(-1) &&
          index < msg.content.length - dynamicTrailingBlocks
        ) {
          stableUserText = userText;
        }
      }
    }
  }
  return { history, stableUserText };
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

  private pool?: ContextPool;
  private users = 0;
  private kv?: KvCache;
  private lifetime = new AbortController();

  constructor(
    config: LlamaCppModelConfig,
    private readonly session?: ModelSession,
  ) {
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
        c.effort ?? null,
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

  get hasContext(): boolean {
    return this.chatPromise !== undefined;
  }

  private pin() {
    this.users++;
    this.pool?.remove(this);
    return this.lifetime.signal;
  }

  private unpin() {
    if (--this.users === 0 && this.allocatedTokens !== undefined)
      this.pool?.park(this);
  }

  /** Free the sequence and native buffers while leaving shared weights loaded. */
  releaseContext(): Promise<void> {
    const pending = this.chatPromise;
    if (!pending) return this.releasing;
    this.pool?.remove(this);
    this.lifetime.abort();
    this.lifetime = new AbortController();
    this.kv = undefined;
    this.chatPromise = undefined;
    this.allocatedTokens = undefined;
    this.releasing = pending
      .then((chat) => chat.context.dispose())
      .catch(() => undefined);
    return this.releasing;
  }

  private async getChat(caller: "title" | "chat"): Promise<LlamaChat> {
    const pending = (this.chatPromise ??= this.initChat(this.config));
    try {
      const chat = await pending;
      if (this.chatPromise === pending)
        this.allocatedTokens = chat.context.contextSize;
      return chat;
    } catch (error) {
      // Titles run before chat and swallow errors. Share a failed allocation
      // with the same turn's chat, then allow a new prompt to try again.
      if (caller === "chat" && this.chatPromise === pending)
        this.chatPromise = undefined;
      throw error;
    }
  }

  /** The title plugin runs this before the turn takes ownership of the sequence. */
  async generateTitle(
    system: string,
    prompt: string,
    timeoutMs: number,
  ): Promise<string> {
    const lifetime = this.pin();
    try {
      const chat = await this.getChat("title");
      lifetime.throwIfAborted();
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
            signal: AbortSignal.any([lifetime, AbortSignal.timeout(timeoutMs)]),
            budgets: { thoughtTokens: 0 },
            maxTokens: Math.min(64, this.config.maxTokens ?? 64),
          },
        );
        return result.response;
      } finally {
        title.dispose({ disposeSequence: false });
      }
    } finally {
      this.unpin();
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
    // thinking settings derived from the session effort.
    const { effort } = config;
    const reasoningEnabled = effort !== undefined;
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
    const contextOptions = {
      flashAttention,
      failedCreationRemedy: false,
    } as const;
    this.pool = contextPool(llama);
    const context = await this.pool.allocate(
      llama,
      async (): Promise<LlamaContext> => {
        try {
          return await model.createContext({
            ...contextOptions,
            contextSize: requested,
          });
        } catch (error) {
          // An unconfigured window already used the runtime estimate.
          if (
            requested === undefined ||
            !(
              error instanceof InsufficientMemoryError ||
              (error instanceof Error &&
                error.message === "Failed to create context")
            )
          ) {
            throw error;
          }
          // Let the runtime estimate once with a smaller working batch. If
          // allocation still fails, propagate the error without shrinking again.
          return model.createContext({
            ...contextOptions,
            contextSize: { max: requested },
            batchSize: 128,
          });
        }
      },
    );
    this.kv = this.session
      ? new KvCache(this.session, modelPath, config.effort)
      : undefined;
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
    options?.cancelSignal?.throwIfAborted();
    const lifetime = this.pin();
    const stop = new AbortController();
    const signal = AbortSignal.any([
      lifetime,
      stop.signal,
      ...(options?.cancelSignal ? [options.cancelSignal] : []),
    ]);
    try {
      yield* this.streamChat(messages, options, signal, stop);
    } finally {
      this.unpin();
    }
  }

  private async *streamChat(
    messages: Message[],
    options: StreamOptions | undefined,
    signal: AbortSignal,
    stop: AbortController,
  ): AsyncIterable<ModelStreamEvent> {
    let chat: LlamaChat;
    try {
      chat = await this.getChat("chat");
    } catch (e) {
      if (e instanceof ModelError) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new ModelError(`llama.cpp initialization failed: ${msg}`, {
        cause: e,
      });
    }

    signal.throwIfAborted();
    const cacheEnabled = this.config.promptCache === true;
    if (!cacheEnabled) {
      // Drop the sequence's evaluated KV state so this turn prefills the
      // full conversation from scratch instead of reusing the prior
      // turn's prefix.
      await chat.sequence.clearHistory();
    }

    const systemText = extractSystemText(options?.systemPrompt);
    const { history, stableUserText } = strandsMessagesToHistory(
      messages,
      systemText,
      options?.dynamicTrailingBlocks,
    );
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

    // Keep the shared system and per-session disk snapshots independent
    // of the pending user message.
    if (
      userTurn &&
      !extractingMemory.getStore() &&
      cacheEnabled &&
      (this.kv || chat.sequence.needsCheckpoints)
    ) {
      try {
        const previous = history.slice(0, -2);
        const checkpoint = async (initialUserPrompt = "") => {
          await chat.loadChatAndCompleteUserMessage(previous, {
            functions,
            maxTokens: 0,
            initialUserPrompt,
            signal,
          });
          await chat.sequence.takeCheckpoint();
        };
        if (previous.length) {
          if (this.kv) await this.kv.preload(chat, previous, functions, signal);
          else await checkpoint();
        }

        // Hybrid models can only rewind to checkpoints. On the next turn
        // Strands drops injected text and Qwen drops its thought markers,
        // invalidating the wrapper's post-prompt checkpoint. Save the stable
        // user text in memory too, avoiding a second prefill for long inputs.
        // Short messages cost less to replay than another template render.
        if (chat.sequence.needsCheckpoints && stableUserText.length >= 512)
          await checkpoint(stableUserText);
      } catch {
        // Some templates cannot render an unfinished user message. The
        // regular generation path can still render the complete conversation.
        signal.throwIfAborted();
      }
    }

    // Budget 0 closes any thought segment as soon as it opens, covering models
    // whose template ignores the wrapper's discourage setting (e.g. DeepSeek
    // R1 distills that always think).
    signal.throwIfAborted();
    const thoughtBudget = this.config.effort
      ? REASONING_BUDGET_TOKENS[this.config.effort]
      : 0;

    let done = false;
    let failure: unknown;
    const generation = chat
      .generateResponse(history, {
        signal,
        ...(functions ? { functions } : {}),
        ...(this.config.maxTokens !== undefined
          ? { maxTokens: this.config.maxTokens }
          : {}),
        ...(this.config.temperature !== undefined
          ? { temperature: this.config.temperature }
          : {}),
        ...(this.config.topP !== undefined ? { topP: this.config.topP } : {}),
        budgets: { thoughtTokens: thoughtBudget },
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
        for (const call of functionCalls) {
          const name = call.functionName;
          const toolUseId = randomUUID();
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

    try {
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
    } finally {
      if (!done) stop.abort();
      await generation;
    }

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
