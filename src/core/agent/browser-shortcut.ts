import { randomUUID } from "node:crypto";
import {
  Model,
  ModelContentBlockDeltaEvent,
  ModelContentBlockStartEvent,
  ModelContentBlockStopEvent,
  ModelMessageStartEvent,
  ModelMessageStopEvent,
  type ModelStreamEvent,
  type Message,
} from "@strands-agents/sdk";

// Only a single recent browser session owned by this agent is unambiguous.
// Never reach into the user's default browser or create a new one.
const active = new WeakMap<object, Map<string, number>>();
const pending = new WeakMap<
  object,
  { text: string; direction: string; at: number }
>();
const results = new WeakMap<object, string>();
export function browserActivity(agent: object, session: string, open: boolean) {
  const sessions = active.get(agent) ?? new Map<string, number>();
  if (open) sessions.set(session, Date.now());
  else sessions.delete(session);
  active.set(agent, sessions);
}
export function voiceShortcut(
  agent: object,
  text: string,
  direction?: "up" | "down",
) {
  pending.delete(agent);
  if (direction)
    pending.set(agent, {
      text,
      direction,
      at: Date.now(),
    });
}

// Generate an ordinary SDK tool call so visibility, approval hooks, steering,
// cancellation, command logging and tool results all retain their semantics.
class ScrollModel extends Model {
  constructor(
    private action?: { session: string; direction: string; id: string },
  ) {
    super();
  }
  override getConfig() {
    return { modelId: "hooman-local-scroll" };
  }
  override updateConfig() {}
  override async *stream(): AsyncIterable<ModelStreamEvent> {
    yield new ModelMessageStartEvent({
      type: "modelMessageStartEvent",
      role: "assistant",
    });
    const action = this.action;
    if (action) {
      yield new ModelContentBlockStartEvent({
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name: "browser", toolUseId: action.id },
      });
      yield new ModelContentBlockDeltaEvent({
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify({
            session: action.session,
            reuse: true,
            commands: [["scroll", action.direction]],
          }),
        },
      });
    } else {
      yield new ModelContentBlockStartEvent({
        type: "modelContentBlockStartEvent",
      });
      yield new ModelContentBlockDeltaEvent({
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Scroll command sent." },
      });
    }
    yield new ModelContentBlockStopEvent({
      type: "modelContentBlockStopEvent",
    });
    yield new ModelMessageStopEvent({
      type: "modelMessageStopEvent",
      stopReason: action ? "toolUse" : "endTurn",
    });
  }
}
export function browserShortcut(
  agent: object,
  messages: readonly Message[],
  visible: boolean,
) {
  const request = pending.get(agent),
    id = results.get(agent);
  pending.delete(agent);
  results.delete(agent);
  const last = messages.at(-1);
  if (!visible || last?.role !== "user") return;
  const result = last.content[0];
  if (
    !request &&
    id &&
    last.content.length === 1 &&
    result?.type === "toolResultBlock" &&
    result.toolUseId === id &&
    result.status === "success"
  ) {
    const block = result.content[0];
    if (
      block?.type === "jsonBlock" &&
      block.json &&
      typeof block.json === "object" &&
      "$value" in block.json
    ) {
      const rows = block.json.$value;
      if (
        Array.isArray(rows) &&
        rows.length === 1 &&
        rows[0] &&
        typeof rows[0] === "object" &&
        !("error" in rows[0])
      )
        return new ScrollModel();
    }
  }
  if (
    !request ||
    Date.now() - request.at > 3000 ||
    result?.type !== "textBlock" ||
    !result.text.startsWith(request.text + "\n")
  )
    return;
  const sessions = active.get(agent);
  if (sessions?.size !== 1) return;
  const target = sessions.entries().next().value;
  if (!target || Date.now() - target[1] > 60000) return;
  const callId = "scroll_" + randomUUID().replaceAll("-", "");
  results.set(agent, callId);
  return new ScrollModel({
    id: callId,
    session: target[0],
    direction: request.direction,
  });
}
