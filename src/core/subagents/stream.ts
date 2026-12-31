import type { Agent } from "@strands-agents/sdk";
import { approvalPreview } from "../approvals/presentation.js";
import type { SubagentRun } from "./runs.js";

/** Project only child activity, never the inherited prompt or parent history. */
export async function streamTranscript(
  stream: ReturnType<Agent["stream"]>,
  run: Pick<SubagentRun, "append">,
) {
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
