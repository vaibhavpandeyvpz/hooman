import type { Control } from "../vision/controls.js";
import { routes, type Decision, type Route } from "../decisions/routes.js";
import type { WindowInfo as Target } from "../vision/window.js";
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

type Action = {
  id: string;
  input: object;
  target: Target;
  control?: Control;
};
const pending = new WeakMap<
  object,
  { text: string; route: Decision; target?: Target; at: number }
>();
const results = new WeakMap<object, Action>();
export function voiceControl(agent: object, id: string) {
  const action = results.get(agent);
  return action?.id === id ? action.control : undefined;
}
export function voiceTarget(agent: object, id: string) {
  const action = results.get(agent);
  return action?.id === id ? action.target : undefined;
}
export function queueVoiceAction(
  agent: object,
  text: string,
  route?: Decision,
  target?: Target,
) {
  pending.delete(agent);
  if (route && route !== "agent")
    pending.set(agent, { text, route, target, at: Date.now() });
}

function actionFor(
  route: Decision,
  target: Target | undefined,
  tools: readonly string[],
): Action | undefined {
  const id = "voice_" + randomUUID().replaceAll("-", "");
  if (!target || !tools.includes("computer")) return;
  if (typeof route === "object") {
    const { control } = route;
    return {
      id,
      target,
      control,
      input: {
        commands: [{ command: "click", args: { ref_id: control.ref } }],
      },
    };
  }
  if (!Object.hasOwn(routes, route)) return;
  // Only send browser accelerators to a stable, known foreground browser.
  if (
    !/^(?:(?:google )?chrome|chromium|(?:microsoft )?edge|msedge|(?:mozilla )?firefox|safari|brave(?: browser)?)(?:\.exe)?$/i.test(
      target.app,
    )
  )
    return;
  const mod = process.platform === "darwin" ? "cmd" : "ctrl";
  const keys: Partial<Record<Route, string>> = {
    nextTab: "ctrl+tab",
    previousTab: "ctrl+shift+tab",
    zoomIn: mod + "+=",
    zoomOut: mod + "+-",
    find: mod + "+f",
    newTab: mod + "+t",
    reload: mod + "+r",
    back: process.platform === "darwin" ? "cmd+[" : "alt+left",
    forward: process.platform === "darwin" ? "cmd+]" : "alt+right",
    scrollUp: "pageup",
    scrollDown: "pagedown",
  };
  const combo = keys[route];
  if (combo)
    return {
      id,
      target,
      input: {
        commands: [{ command: "press", args: { window_id: target.id, combo } }],
      },
    };
}

// Generate an ordinary SDK tool call so visibility, approval hooks, steering,
// cancellation, command logging and tool results all retain their semantics.
class VoiceModel extends Model {
  constructor(private action?: Action) {
    super();
  }
  override getConfig() {
    return { modelId: "hooman-voice-action" };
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
        start: {
          type: "toolUseStart",
          name: "computer",
          toolUseId: action.id,
        },
      });
      yield new ModelContentBlockDeltaEvent({
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify(action.input),
        },
      });
    } else {
      yield new ModelContentBlockStartEvent({
        type: "modelContentBlockStartEvent",
      });
      yield new ModelContentBlockDeltaEvent({
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Command sent." },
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
// Distinguish a successful synthetic acknowledgement from genuine assistant
// text without matching words or exposing a marker in the conversation.
const acknowledgements = new WeakSet<object>();
export function isVoiceAcknowledgement(agent: object) {
  return acknowledgements.has(agent);
}
export function voiceActionModel(
  agent: object,
  messages: readonly Message[],
  tools: readonly string[],
) {
  acknowledgements.delete(agent);
  const request = pending.get(agent),
    previous = results.get(agent);
  pending.delete(agent);
  results.delete(agent);
  const last = messages.at(-1);
  if (last?.role !== "user") return;
  const result = last.content[0];
  if (
    !request &&
    previous &&
    last.content.length === 1 &&
    result?.type === "toolResultBlock" &&
    result.toolUseId === previous.id &&
    result.status === "success"
  ) {
    const block = result.content[0];
    if (
      block?.type === "jsonBlock" &&
      block.json &&
      typeof block.json === "object"
    ) {
      const value = "$value" in block.json ? block.json.$value : block.json;
      if (
        value &&
        typeof value === "object" &&
        "results" in value &&
        Array.isArray(value.results) &&
        value.results.length === 1 &&
        value.results[0] &&
        typeof value.results[0] === "object" &&
        "ok" in value.results[0] &&
        value.results[0].ok === true
      ) {
        acknowledgements.add(agent);
        return new VoiceModel();
      }
    }
  }
  if (
    !request ||
    Date.now() - request.at > 3000 ||
    result?.type !== "textBlock" ||
    result.text !== request.text
  )
    return;
  const action = actionFor(request.route, request.target, tools);
  if (!action) return;
  results.set(agent, action);
  return new VoiceModel(action);
}
