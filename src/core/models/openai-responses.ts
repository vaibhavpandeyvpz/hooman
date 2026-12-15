import { EventSourceParserStream } from "eventsource-parser/stream";
import type { EventSourceMessage } from "eventsource-parser/stream";
import type { ResponseStreamEvent } from "openai/resources/responses/responses";

// Strands consumes text deltas, not the assistant message in response.completed.
// Normalize at the Responses transport boundary, before that snapshot is lost.
export const fetchResponses: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("text/event-stream")
  )
    return response;

  const streamed = new Map<string, string>();
  let hasReply = false;
  const body = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .pipeThrough(
      new TransformStream<EventSourceMessage, string>({
        transform({ event, data }, controller) {
          if (data !== "[DONE]") {
            const e: ResponseStreamEvent = JSON.parse(data);
            if (e.type === "response.output_text.delta") {
              const key = `${e.output_index}:${e.content_index}`;
              streamed.set(key, (streamed.get(key) ?? "") + e.delta);
              hasReply ||= !!e.delta.trim();
            } else if (
              e.type === "response.output_item.added" &&
              e.item.type === "function_call" &&
              e.item.id
            ) {
              hasReply = true;
            } else if (e.type === "response.completed") {
              for (const [i, item] of (e.response.output ?? []).entries()) {
                if (item.type !== "message") continue;
                for (const [j, part] of item.content.entries()) {
                  const text =
                    part.type === "refusal" ? part.refusal : part.text;
                  const prefix = streamed.get(`${i}:${j}`) ?? "";
                  if (
                    text &&
                    text.length > prefix.length &&
                    text.startsWith(prefix)
                  ) {
                    const delta = text.slice(prefix.length);
                    controller.enqueue(
                      `data: ${JSON.stringify({ type: "response.output_text.delta", output_index: i, content_index: j, item_id: item.id, delta })}\n\n`,
                    );
                    hasReply ||= !!delta.trim();
                  }
                }
              }
              if (!hasReply)
                throw new Error(
                  "The Responses API completed without returning assistant text or a tool call. Check the provider route or try another model.",
                );
            }
          }
          controller.enqueue(
            `${event ? `event: ${event}\n` : ""}${data
              .split("\n")
              .map((line) => `data: ${line}`)
              .join("\n")}\n\n`,
          );
        },
      }),
    )
    .pipeThrough(new TextEncoderStream());
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
};
