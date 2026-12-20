import {
  CachePointBlock,
  InvokeModelStage,
  Message,
  TextBlock,
} from "@strands-agents/sdk";
import type {
  LocalAgent,
  Plugin,
  SystemContentBlock,
  SystemPrompt,
} from "@strands-agents/sdk";
import { LlmProvider } from "../models/types.js";

/**
 * Providers whose Strands model adapter honors `CachePointBlock` breakpoints
 * (they emit Anthropic `cache_control` / Bedrock `cachePoint`). Every other
 * provider either caches automatically server-side (OpenAI, Azure/Vercel) or
 * warns and ignores cache points, so we skip them to avoid noise/errors.
 */
const CACHE_CAPABLE_PROVIDERS: ReadonlySet<string> = new Set([
  LlmProvider.Anthropic,
  LlmProvider.Bedrock,
]);

const CACHEABLE_BLOCK_TYPES: ReadonlySet<string> = new Set([
  "textBlock",
  "imageBlock",
  "toolUseBlock",
  "toolResultBlock",
  "documentBlock",
]);

/**
 * Adds prompt-cache breakpoints to model input for providers that require them.
 *
 * At {@link InvokeModelStage.Input}, after skills, mode and time injection,
 * mark two stable boundaries for Anthropic and Bedrock:
 *
 * - one cache point at the end of the system prompt (caches the stable
 *   `tools → system` prefix), and
 * - one rolling cache point after the last message’s stable content, before
 *   any injected context that Strands can omit on the next request.
 *
 * Two breakpoints stays well under Anthropic's four-breakpoint limit. Providers
 * that cache automatically (OpenAI, Azure) are left untouched.
 *
 * @param getProvider - Returns the current provider type; evaluated per call so
 * runtime model switches (chat `/model`, ACP) are respected.
 */
export function createPromptCachePlugin(opts: {
  getProvider: () => string;
}): Plugin {
  return {
    name: "hooman:prompt-cache",
    initAgent(agent: LocalAgent): void {
      agent.addMiddleware(InvokeModelStage.Input, (context) => {
        if (!CACHE_CAPABLE_PROVIDERS.has(opts.getProvider())) {
          return context;
        }
        return {
          ...context,
          systemPrompt: withSystemCachePoint(context.systemPrompt),
          messages: withLastMessageCachePoint(
            context.messages,
            context.dynamicTrailingBlocks,
          ),
        };
      });
    },
  };
}

function withSystemCachePoint(
  prompt: SystemPrompt | undefined,
): SystemPrompt | undefined {
  if (prompt === undefined) {
    return prompt;
  }
  const blocks: SystemContentBlock[] =
    typeof prompt === "string"
      ? prompt.length > 0
        ? [new TextBlock(prompt)]
        : []
      : [...prompt];
  if (blocks.length === 0) {
    return prompt;
  }
  const last = blocks[blocks.length - 1];
  if (last && last.type === "cachePointBlock") {
    return blocks;
  }
  blocks.push(new CachePointBlock({ cacheType: "default" }));
  return blocks;
}

function withLastMessageCachePoint(
  messages: readonly Message[],
  dynamicTrailingBlocks = 0,
): readonly Message[] {
  if (messages.length === 0) {
    return messages;
  }
  const index = messages.length - 1;
  const last = messages[index]!;
  const content = last.content;
  // ContextInjector appends InjectedBlocks. Other SDK middleware can also
  // append per-call text marked by dynamicTrailingBlocks.
  const injected = content.findIndex((block) => block.type === "injectedBlock");
  const boundary = Math.min(
    injected < 0 ? content.length : injected,
    content.length - dynamicTrailingBlocks,
  );
  const tail = content[boundary - 1];
  // Nothing to anchor the breakpoint to, or one is already present.
  if (!tail || !CACHEABLE_BLOCK_TYPES.has(tail.type)) {
    return messages;
  }
  const next = [...messages];
  next[index] = new Message({
    role: last.role,
    trackingId: last.trackingId,
    content: [
      ...content.slice(0, boundary),
      new CachePointBlock({ cacheType: "default" }),
      ...content.slice(boundary),
    ],
    ...(last.metadata !== undefined && { metadata: last.metadata }),
  });
  return next;
}
