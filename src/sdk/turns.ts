import type { Agent, AgentResult, AgentStreamEvent } from "@strands-agents/sdk";
import { runAgentTurn } from "../core/agent/goal.js";
import { goalPrompt } from "../core/prompts/goal.js";
import { runWithAgentMemoryScope } from "../core/memory/index.js";
import { runWithCwd } from "../core/utils/cwd-context.js";
import type {
  Hooman,
  HoomanEvent,
  HoomanResult,
  RunOptions,
  StreamOptions,
} from "./index.js";

function toEvent(event: AgentStreamEvent): HoomanEvent | undefined {
  switch (event.type) {
    case "modelStreamUpdateEvent": {
      const update = event.event;
      if (
        update.type === "modelContentBlockDeltaEvent" &&
        update.delta.type === "textDelta" &&
        update.delta.text
      ) {
        return { type: "text", text: update.delta.text };
      }
      break;
    }
    case "beforeToolCallEvent":
      return {
        type: "tool-start",
        id: event.toolUse.toolUseId,
        name: event.toolUse.name,
        input: event.toolUse.input,
      };
    case "afterToolCallEvent":
      return {
        type: "tool-end",
        id: event.toolUse.toolUseId,
        name: event.toolUse.name,
        success: event.result.status === "success",
      };
  }
}

function toResult(sessionId: string, result: AgentResult): HoomanResult {
  const text = result.lastMessage.content.flatMap((block) => {
    if (block.type === "textBlock") return [block.text];
    if (block.type === "citationsBlock")
      return block.content.map((part) => part.text);
    return [];
  });
  return {
    sessionId,
    text: text.join("\n"),
    stopReason: result.stopReason,
    usage: result.metrics?.accumulatedUsage,
  };
}

export function createSessionHandle(
  agent: Agent,
  cwd: string,
  sessionId: string,
  dispose: () => Promise<void>,
): Hooman {
  let active:
    { controller: AbortController; finish: () => Promise<void> } | undefined;
  let closing: Promise<void> | undefined;

  function begin(
    prompt: string,
    options: StreamOptions,
    finish: () => Promise<void>,
  ) {
    if (closing) throw new Error("Hooman session is closed.");
    if (active) throw new Error("A turn is already running in this session.");
    if (!prompt.trim()) throw new Error("Provide a non-empty prompt.");
    const controller = new AbortController();
    const signal = options.signal
      ? AbortSignal.any([controller.signal, options.signal])
      : controller.signal;
    signal.throwIfAborted();
    active = { controller, finish };
    return signal;
  }

  async function run(
    prompt: string,
    options: RunOptions = {},
  ): Promise<HoomanResult> {
    const finished = Promise.withResolvers<void>();
    const signal = begin(prompt, options, () => finished.promise);
    const goal = options.goal ? prompt : undefined;
    try {
      let result: AgentResult | undefined;
      const outcome = await runWithCwd(cwd, () =>
        runAgentTurn(
          agent,
          goal,
          options.onGoalProgress ?? (() => {}),
          async () => {
            signal.throwIfAborted();
            result = await agent.invoke(goal ? goalPrompt(goal) : prompt, {
              cancelSignal: signal,
              limits: options.limits,
            });
          },
        ),
      );
      signal.throwIfAborted();
      if (!result) throw new Error("Turn ended without a result.");
      return {
        ...toResult(sessionId, result),
        ...(goal && { goalMet: outcome?.passed === true }),
      };
    } finally {
      active = undefined;
      finished.resolve();
    }
  }

  function stream(prompt: string, options: StreamOptions = {}) {
    const iterator = turn();
    return iterator;

    async function* turn(): AsyncGenerator<HoomanEvent, void> {
      const signal = begin(prompt, options, async () => {
        await iterator.return();
      });
      const source = agent.stream(prompt, {
        cancelSignal: signal,
        limits: options.limits,
      });
      let result: HoomanResult | undefined;
      try {
        while (true) {
          signal.throwIfAborted();
          // Async generators run in the context of each next(), not their creation.
          const step = await runWithCwd(cwd, () =>
            runWithAgentMemoryScope(agent, () => source.next()),
          );
          signal.throwIfAborted();
          if (step.done) {
            result = toResult(sessionId, step.value);
            break;
          }
          const event = toEvent(step.value);
          if (event) yield event;
        }
      } finally {
        try {
          if (!result) {
            active?.controller.abort();
            await runWithCwd(cwd, async () => source[Symbol.asyncDispose]());
          }
        } finally {
          active = undefined;
        }
      }
      yield { type: "done", result };
    }
  }

  function close(): Promise<void> {
    return (closing ??= runWithCwd(cwd, async () => {
      try {
        if (active) {
          active.controller.abort();
          await active.finish();
        }
      } finally {
        await dispose();
      }
    }));
  }

  return {
    sessionId,
    stream,
    run,
    close,
    [Symbol.asyncDispose]: close,
  };
}
