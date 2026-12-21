import { randomUUID } from "node:crypto";
import { Model, ModelError } from "@strands-agents/sdk";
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
  JsChatMessage,
  JsGenerateOptions,
  JsGenerateResult,
  JsToken,
  JsTool,
  MlexModel,
} from "mlex.js";
import type { ModelSession } from "../index.js";
import { extractingMemory } from "../../memory/runtime.js";
import { mlxSnapshotPath, pruneMlxSnapshots } from "./snapshots.js";
import { resolveModelDir } from "./resolve-model.js";
import { mlxUnsupportedReason } from "./support.js";
import {
  REASONING_BUDGET_TOKENS,
  type ReasoningEffort,
  type MlxPromptCacheConfig,
} from "../types.js";

export interface MlxModelConfig extends BaseModelConfig {
  /**
   * Model spec: `owner/repo` Hugging Face repo in MLX format (e.g.
   * `mlx-community/...`) or a local MLX model directory containing
   * `config.json` + safetensors weights.
   */
  modelId?: string;
  /** Hugging Face access token for gated/private repos (falls back to `HF_TOKEN`). */
  hfToken?: string;
  /**
   * Whether turns may reuse KV state from mlex's internal prompt-cache pool
   * (prefix matching against previous calls), applied once when the model
   * is loaded. `undefined`/`false` disables caching entirely (every
   * generate call forwards `promptCache: false`); an object (even `{}`)
   * enables it, with its fields overriding mlex's own pool-sizing defaults.
   */
  promptCache?: MlxPromptCacheConfig | false;
  /** Runtime selection for this session. Omission disables thinking. */
  effort?: ReasoningEffort;
}

/**
 * mlex.js caps generation at 256 tokens when `maxTokens` is unset — far too
 * low for agent turns — so apply our own default instead.
 */
const DEFAULT_MAX_TOKENS = 8192;

/**
 * Loaded MLX models are expensive (weights in unified memory), so share them
 * process-wide keyed by resolved model directory. mlex.js is stateless like
 * the OpenAI/Anthropic APIs — every `generate` call takes the full
 * transcript, and an internal prompt-cache pool transparently reuses KV
 * state when a complete cached sequence matches the rendered prefix.
 */
const loadedModelPromises = new Map<string, Promise<MlexModel>>();

function poolOptions(cache: MlxModelConfig["promptCache"]) {
  const options = cache || {};
  // Disk policy and per-request opt-out must not split the shared weights.
  return {
    maxEntries: options.maxEntries,
    ttlSeconds: options.ttl,
    minCacheableTokens: options.minTokens,
    maxBytes: options.maxBytes,
  };
}

/**
 * Streamed token classification is best-effort at token granularity, so the
 * reasoning-span markers themselves (`<think>`/`</think>`, Gemma4's channel
 * markers) can arrive inside `kind: "reasoning"` deltas. The final result's
 * `reasoning` field is marker-stripped — only the incremental stream carries
 * them — so strip them here to keep the reasoning block to the chain of
 * thought.
 */
const REASONING_MARKER_RE = /<\/?think>|<\|channel\|?>thought|<\/?channel\|>/g;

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

function toolResultToText(block: ToolResultBlock): string {
  const parts: string[] = [];
  for (const c of block.content) {
    if (c.type === "textBlock") {
      parts.push(c.text);
    } else if (c.type === "jsonBlock") {
      parts.push(JSON.stringify(c.json));
    } else if (c.type === "imageBlock") {
      parts.push("(mlx: image tool results are not supported)");
    }
  }
  const joined = parts.join("\n");
  if (joined.length > 0) {
    return joined;
  }
  return block.status === "error" ? "(tool error)" : "";
}

/**
 * Convert Strands conversation history to mlex.js `JsChatMessage[]` — the
 * same OpenAI-style layout: assistant toolUse blocks become `toolCalls` on
 * the assistant message and the matching toolResult blocks (which Strands
 * puts on the following user message) become `role: "tool"` messages
 * referencing the call id. Image blocks with inline bytes are attached as
 * `images` when the loaded checkpoint accepts them.
 */
function strandsMessagesToHistory(
  messages: Message[],
  systemText: string | undefined,
  supportsImages: boolean,
): JsChatMessage[] {
  const history: JsChatMessage[] = [];
  if (systemText) {
    history.push({ role: "system", content: systemText });
  }

  const appendText = (msg: JsChatMessage, text: string) => {
    msg.content = msg.content.length > 0 ? `${msg.content}\n${text}` : text;
  };

  const blockToText = (block: ContentBlock): string | undefined => {
    if (block.type === "textBlock") {
      return block.text;
    }
    if (
      block.type === "imageBlock" ||
      block.type === "videoBlock" ||
      block.type === "documentBlock"
    ) {
      return `(mlx: ${block.type} content is not supported by this model)`;
    }
    return undefined;
  };

  for (const msg of messages) {
    for (const block of msg.content) {
      if (msg.role === "assistant") {
        if (block.type === "toolUseBlock") {
          const b = block as ToolUseBlock;
          const call = {
            id: b.toolUseId,
            name: b.name,
            argumentsJson: JSON.stringify(b.input ?? {}),
          };
          const last = history.at(-1);
          if (last?.role === "assistant") {
            last.toolCalls = [...(last.toolCalls ?? []), call];
          } else {
            history.push({ role: "assistant", content: "", toolCalls: [call] });
          }
          continue;
        }
        if (block.type === "reasoningBlock") {
          // Prior turns' chain of thought is not replayed into the context.
          continue;
        }
        const text = blockToText(block);
        if (text !== undefined && text.length > 0) {
          const last = history.at(-1);
          if (last?.role === "assistant") {
            appendText(last, text);
          } else {
            history.push({ role: "assistant", content: text });
          }
        }
        continue;
      }
      // user role
      if (block.type === "toolResultBlock") {
        const b = block as ToolResultBlock;
        history.push({
          role: "tool",
          content: toolResultToText(b),
          toolCallId: b.toolUseId,
        });
        continue;
      }
      if (block.type === "imageBlock" && supportsImages) {
        const source = block.source as { bytes?: Uint8Array };
        if (source.bytes !== undefined) {
          const last = history.at(-1);
          const target =
            last?.role === "user" && last.toolCalls === undefined
              ? last
              : (history.push({ role: "user", content: "" }), history.at(-1)!);
          target.images = [...(target.images ?? []), Buffer.from(source.bytes)];
          continue;
        }
      }
      const text = blockToText(block);
      if (text !== undefined && text.length > 0) {
        const last = history.at(-1);
        if (last?.role === "user" && last.toolCalls === undefined) {
          appendText(last, text);
        } else {
          history.push({ role: "user", content: text });
        }
      }
    }
  }
  return history;
}

/**
 * Convert Strands tool specs to mlex.js `JsTool`s. mlex takes standard JSON
 * Schema `parameters` directly — no GBNF conversion or schema mangling.
 */
function strandsToolsToDefinitions(
  toolSpecs: ToolSpec[] | undefined,
): JsTool[] | undefined {
  if (!toolSpecs?.length) {
    return undefined;
  }
  return toolSpecs.map((spec) => ({
    name: spec.name,
    ...(spec.description ? { description: spec.description } : {}),
    parameters: spec.inputSchema ?? { type: "object", properties: {} },
  }));
}

type StreamQueueItem =
  { token: JsToken } | { result: JsGenerateResult } | { error: unknown };

/** Strands {@link Model} backed by in-process Apple MLX via `mlex.js`. */
export class StrandsMlxModel extends Model<MlxModelConfig> {
  private config: MlxModelConfig;
  private modelPromise: Promise<MlexModel> | undefined;

  private lifetime = new AbortController();

  get hasContext() {
    return this.modelPromise !== undefined;
  }

  releaseContext(): void {
    this.lifetime.abort();
    this.lifetime = new AbortController();
    this.modelPromise = undefined;
  }

  constructor(
    config: MlxModelConfig,
    private readonly session?: ModelSession,
  ) {
    super();
    this.config = { ...config };
  }

  updateConfig(modelConfig: MlxModelConfig): void {
    const modelKey = (c: MlxModelConfig) =>
      JSON.stringify([c.modelId, poolOptions(c.promptCache)]);
    const before = modelKey(this.config);
    this.config = { ...this.config, ...modelConfig };
    if (modelKey(this.config) !== before) {
      this.releaseContext();
    }
  }

  getConfig(): MlxModelConfig {
    return { ...this.config };
  }

  private getModel(): Promise<MlexModel> {
    this.modelPromise ??= this.initModel();
    return this.modelPromise;
  }

  /** Share chat's first load, but keep title generation out of its KV state. */
  async generateTitle(
    system: string,
    prompt: string,
    timeoutMs: number,
  ): Promise<string> {
    const lifetime = this.lifetime.signal;
    const model = await this.getModel();
    lifetime.throwIfAborted();
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(timeoutMs)]);
    const result = await model.generate(
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      {
        signal,
        enableThinking: false,
        promptCache: false,
        maxTokens: Math.min(64, this.config.maxTokens ?? 64),
      },
    );
    signal.throwIfAborted();
    return result.finishReason === "aborted" ? "" : result.text;
  }

  private async initModel(): Promise<MlexModel> {
    const modelId = this.config.modelId;
    if (!modelId) {
      throw new ModelError("MLX model is not configured");
    }
    // Bail out cleanly on unsupported systems before downloading weights,
    // fetching the native package, or dlopen-ing it — loading mlex.js on an
    // incompatible platform/macOS can abort the process rather than throw.
    const unsupported = mlxUnsupportedReason();
    if (unsupported) {
      throw new ModelError(unsupported);
    }
    const modelDir = await resolveModelDir(modelId, this.config.hfToken);
    const pool = poolOptions(this.config.promptCache);
    const cacheKey = JSON.stringify([modelDir, pool]);
    let promise = loadedModelPromises.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const { MlexModel } = await import("mlex.js");
        return MlexModel.load(modelDir, pool);
      })();
      loadedModelPromises.set(cacheKey, promise);
      promise.catch(() => loadedModelPromises.delete(cacheKey));
    }
    return promise;
  }

  private buildGenerateOptions(
    toolSpecs: ToolSpec[] | undefined,
  ): JsGenerateOptions {
    const { effort } = this.config;
    const tools = strandsToolsToDefinitions(toolSpecs);
    return {
      maxTokens: this.config.maxTokens ?? DEFAULT_MAX_TOKENS,
      ...(this.config.temperature !== undefined
        ? { temperature: this.config.temperature }
        : {}),
      ...(this.config.topP !== undefined ? { topP: this.config.topP } : {}),
      ...(tools ? { tools } : {}),
      ...(this.config.promptCache === undefined ||
      this.config.promptCache === false
        ? { promptCache: false }
        : {}),
      enableThinking: effort !== undefined,
      ...(effort
        ? { reasoningBudgetTokens: REASONING_BUDGET_TOKENS[effort] }
        : {}),
    };
  }

  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    const stop = new AbortController();
    const signal = AbortSignal.any([
      stop.signal,
      this.lifetime.signal,
      ...(options?.cancelSignal ? [options.cancelSignal] : []),
    ]);
    signal.throwIfAborted();
    try {
      yield* this.streamChat(messages, options, signal);
    } finally {
      stop.abort();
    }
  }

  private async *streamChat(
    messages: Message[],
    options: StreamOptions | undefined,
    signal: AbortSignal,
  ): AsyncIterable<ModelStreamEvent> {
    let model: MlexModel;
    const pending = this.getModel();
    try {
      model = await pending;
    } catch (e) {
      // Let a failed init (bad model spec, download failure) be retried.
      if (this.modelPromise === pending) this.modelPromise = undefined;
      if (e instanceof ModelError) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new ModelError(`MLX initialization failed: ${msg}`, { cause: e });
    }

    signal.throwIfAborted();
    const systemText = extractSystemText(options?.systemPrompt);
    const history = strandsMessagesToHistory(
      messages,
      systemText,
      model.supportsImages(),
    );
    const generateOptions = this.buildGenerateOptions(options?.toolSpecs);
    generateOptions.signal = signal;
    if (extractingMemory.getStore()) {
      // Extraction uses a different prompt and must leave chat state intact.
      generateOptions.promptCache = false;
    } else if (
      this.session &&
      this.config.promptCache &&
      this.config.promptCache.persist &&
      !history.some((m) => m.images?.length)
    ) {
      generateOptions.snapshotPath = await mlxSnapshotPath(this.session);
      signal.throwIfAborted();
    }

    // Adapt mlex's onToken callback + result promise to a pull-based queue
    // the generator below can drain with backpressure-free yields.
    const queue: StreamQueueItem[] = [];
    let notify: (() => void) | undefined;
    const push = (item: StreamQueueItem) => {
      if (signal.aborted) return;
      queue.push(item);
      notify?.();
      notify = undefined;
    };
    const waitForItem = () =>
      queue.length > 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            notify = resolve;
          });

    const wake = () => notify?.();
    signal.addEventListener("abort", wake, { once: true });
    try {
      model
        .generate(history, generateOptions, (err, token) => {
          if (err) {
            push({ error: err });
          } else {
            push({ token });
          }
        })
        .then(
          (result) => push({ result }),
          (error: unknown) => push({ error }),
        );

      yield new ModelMessageStartEvent({
        type: "modelMessageStartEvent",
        role: "assistant",
      });

      let textBlockOpen = false;
      let reasoningBlockOpen = false;
      const closeOpenBlock = (): ModelStreamEvent | undefined => {
        if (textBlockOpen || reasoningBlockOpen) {
          textBlockOpen = false;
          reasoningBlockOpen = false;
          return new ModelContentBlockStopEvent({
            type: "modelContentBlockStopEvent",
          });
        }
        return undefined;
      };

      let finalResult: JsGenerateResult | undefined;
      while (finalResult === undefined) {
        signal.throwIfAborted();
        await waitForItem();
        signal.throwIfAborted();
        while (queue.length > 0 && finalResult === undefined) {
          signal.throwIfAborted();
          const item = queue.shift()!;
          if ("error" in item) {
            const e = item.error;
            const msg = e instanceof Error ? e.message : String(e);
            throw new ModelError(`MLX generation error: ${msg}`, { cause: e });
          }
          if ("result" in item) {
            finalResult = item.result;
            if (finalResult.finishReason === "aborted")
              throw new DOMException("MLX generation cancelled", "AbortError");
            if (generateOptions.snapshotPath && this.session) {
              await pruneMlxSnapshots(this.session.sessionsRoot);
              signal.throwIfAborted();
            }
            break;
          }
          const token = item.token;
          if (token.kind === "toolCall") {
            // Raw, not-yet-parsed tool-call syntax; the parsed calls arrive
            // on the final result.
            continue;
          }
          const isReasoning = token.kind === "reasoning";
          const text = isReasoning
            ? token.text.replace(REASONING_MARKER_RE, "")
            : token.text;
          if (text.length === 0) {
            continue;
          }
          // Templates emit a newline right after the thinking marker; don't
          // open the reasoning block on whitespace alone.
          if (isReasoning && !reasoningBlockOpen && text.trim().length === 0) {
            continue;
          }
          if (isReasoning ? textBlockOpen : reasoningBlockOpen) {
            const stop = closeOpenBlock();
            if (stop) {
              yield stop;
            }
          }
          if (!textBlockOpen && !reasoningBlockOpen) {
            yield new ModelContentBlockStartEvent({
              type: "modelContentBlockStartEvent",
            });
            if (isReasoning) {
              reasoningBlockOpen = true;
            } else {
              textBlockOpen = true;
            }
          }
          yield new ModelContentBlockDeltaEvent({
            type: "modelContentBlockDeltaEvent",
            delta: isReasoning
              ? { type: "reasoningContentDelta", text }
              : { type: "textDelta", text },
          });
        }
      }

      const stop = closeOpenBlock();
      if (stop) {
        yield stop;
      }

      for (const call of finalResult.toolCalls) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.argumentsJson) ?? {};
        } catch {
          // Unparseable arguments degrade to an empty object; the tool's own
          // schema validation will surface the problem to the model.
        }
        yield new ModelContentBlockStartEvent({
          type: "modelContentBlockStartEvent",
          start: {
            type: "toolUseStart",
            name: call.name,
            // mlex restarts at call_0 each generation. ACP and session
            // history need a distinct ID for every invocation.
            toolUseId: randomUUID(),
          },
        });
        yield new ModelContentBlockDeltaEvent({
          type: "modelContentBlockDeltaEvent",
          delta: {
            type: "toolUseInputDelta",
            input: JSON.stringify(input),
          },
        });
        yield new ModelContentBlockStopEvent({
          type: "modelContentBlockStopEvent",
        });
      }

      const stopReason =
        finalResult.finishReason === "toolCalls"
          ? ("toolUse" as const)
          : finalResult.finishReason === "length"
            ? ("maxTokens" as const)
            : ("endTurn" as const);
      yield new ModelMessageStopEvent({
        type: "modelMessageStopEvent",
        stopReason,
      });

      // mlex reports OpenAI-style usage: `promptTokens` is the full prompt
      // and `cachedTokens` a subset of it served from the prompt-cache pool.
      // The factory marks this model total-inclusive so metadata meters
      // normalize it to the additive shape.
      const { promptTokens, cachedTokens, completionTokens } =
        finalResult.usage;
      yield new ModelMetadataEvent({
        type: "modelMetadataEvent",
        usage: {
          inputTokens: promptTokens,
          outputTokens: completionTokens,
          totalTokens: promptTokens + completionTokens,
          ...(cachedTokens > 0 ? { cacheReadInputTokens: cachedTokens } : {}),
        },
      });
    } catch (e) {
      signal.throwIfAborted();
      if (
        e instanceof ModelError ||
        (e instanceof DOMException && e.name === "AbortError")
      ) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new ModelError(`MLX generation error: ${msg}`, { cause: e });
    } finally {
      signal.removeEventListener("abort", wake);
    }
  }
}
