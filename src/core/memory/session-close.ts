import type { Agent } from "@strands-agents/sdk";
import { releaseModelContext } from "../models/index.js";
import { suggestionsFor } from "../suggestions/prompt.js";
import { stopSideChat } from "../side/chat.js";
import { StrandsMlxModel } from "../models/mlx/strands-mlx.js";
import { StrandsLlamaCppModel } from "../models/llama-cpp/strands-llama-cpp.js";
import { closingSignal, flushAgentMemory } from "./runtime.js";

/** A best-effort memory write must not hold the session open indefinitely. */
export async function closeAgentSession(
  agent: Agent,
  timeoutMs = 2500,
): Promise<void> {
  suggestionsFor(agent)?.cancel();
  await stopSideChat(agent);
  const model = agent.model;
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    // An evicted or unused session shouldn't load weights just to close.
    if (
      (model instanceof StrandsLlamaCppModel ||
        model instanceof StrandsMlxModel) &&
      !model.hasContext
    )
      return;
    await Promise.race([
      closingSignal.run(controller.signal, () => flushAgentMemory(agent)),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve();
        }, timeoutMs);
      }),
    ]);
  } catch {
    // The transcript is persisted independently of memory extraction.
  } finally {
    clearTimeout(timer);
    await releaseModelContext(model);
  }
}
