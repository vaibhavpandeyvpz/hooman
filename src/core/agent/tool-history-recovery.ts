import { isDeepStrictEqual } from "node:util";
import {
  InvokeModelStage,
  Message,
  TextBlock,
  ToolResultBlock,
  type Plugin,
  type ToolUseBlock,
} from "@strands-agents/sdk";

export function createToolHistoryRecoveryPlugin(): Plugin {
  return {
    name: "hooman:tool-history-recovery",
    initAgent(agent) {
      agent.addMiddleware(InvokeModelStage.Input, (context) => {
        const messages = recoverToolHistory(context.messages);
        return messages === context.messages
          ? context
          : { ...context, messages };
      });
      agent.addMiddleware(InvokeModelStage.Output, (output) => {
        const { message, stopReason } = output.result;
        if (
          stopReason !== "toolUse" &&
          message.content.some((block) => block.type === "toolUseBlock")
        ) {
          // The SDK only executes tools on a toolUse stop. Otherwise it saves
          // this message as a final reply, leaving the call without a result.
          throw new Error(
            `The model ended its response with a pending tool call (stop reason: ${stopReason}). The tool was not run. Send another message to continue.`,
          );
        }
        if (stopReason === "toolUse") {
          const repeated = repeatedFailure(agent.messages, message);
          if (repeated) {
            throw new Error(
              `Stopped a repeated tool call. "${repeated}" already failed twice with the same arguments and error. The repeated call was not run.`,
            );
          }
        }
        return output;
      });
    },
  };
}

// Compare completed rounds, not streamed prose or call IDs. A new user
// message, a successful result (including polling), or changed arguments
// must allow the agent to make progress. Parallel calls count as one round.
function repeatedFailure(
  history: readonly Message[],
  next: Message,
): string | undefined {
  const calls = next.content.filter((block) => block.type === "toolUseBlock");
  if (!calls.length) return;
  const previous = failedRound(history.at(-2), history.at(-1));
  if (!previous) return;
  const earlier = failedRound(history.at(-4), history.at(-3));
  if (!earlier) return;
  const repeated = calls.every((call) => {
    const matches = (other: ToolUseBlock) =>
      call.name === other.name && isDeepStrictEqual(call.input, other.input);
    const last = previous.find((item) => matches(item.call));
    return (
      last &&
      earlier.some(
        (item) =>
          matches(item.call) && isDeepStrictEqual(item.error, last.error),
      )
    );
  });
  return repeated ? calls[0]?.name : undefined;
}

function failedRound(request?: Message, response?: Message) {
  if (request?.role !== "assistant" || response?.role !== "user") return;
  const calls = request.content.filter(
    (block) => block.type === "toolUseBlock",
  );
  if (!calls.length || calls.length !== response.content.length) return;
  const failures = [];
  for (const block of response.content) {
    if (block.type !== "toolResultBlock" || block.status !== "error") return;
    const call = calls.find((item) => item.toolUseId === block.toolUseId);
    if (!call) return;
    failures.push({ call, error: block.content });
  }
  return failures;
}

export function recoverToolHistory(
  messages: readonly Message[],
): readonly Message[] {
  // A snapshot can capture a tool call before its result was recorded. Repair
  // the request only: changing saved history would shift ACP rewind boundaries.
  let repaired: Message[] | undefined;
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]!;
    const calls =
      message.role === "assistant"
        ? message.content.filter((block) => block.type === "toolUseBlock")
        : [];
    if (!calls.length) {
      repaired?.push(message);
      continue;
    }

    const next = messages[index + 1];
    const reply = next?.role === "user" ? next : undefined;
    const resultIds = new Set(
      reply?.content.flatMap((block) =>
        block.type === "toolResultBlock" ? [block.toolUseId] : [],
      ),
    );
    const missing = calls.filter((call) => !resultIds.has(call.toolUseId));
    if (!missing.length) {
      repaired?.push(message);
      continue;
    }

    repaired ??= messages.slice(0, index);
    repaired.push(
      message,
      new Message({
        role: "user",
        // Anthropic requires tool results before ordinary user content.
        content: [
          ...missing.map(
            ({ toolUseId }) =>
              new ToolResultBlock({
                toolUseId,
                status: "error",
                content: [
                  new TextBlock(
                    "No tool result was recorded for this call. Its outcome is unknown.",
                  ),
                ],
              }),
          ),
          ...(reply?.content ?? []),
        ],
        ...(reply?.metadata !== undefined && { metadata: reply.metadata }),
      }),
    );
    if (reply) index++;
  }
  return repaired ?? messages;
}
