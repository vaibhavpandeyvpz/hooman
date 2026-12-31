import { TextBlock, type ToolContext } from "@strands-agents/sdk";
import { ChatTurnSteeringController } from "../agent/turn-steering.js";
import { redactText } from "../approvals/presentation.js";
import type { SubagentSnapshot } from "./types.js";

type Listener = (run: SubagentSnapshot) => void;
type Entry = SubagentSnapshot["entries"][number];
const maxCharacters = 48_000;
const maxHistory = 20;

class Runs {
  readonly items = new Map<string, SubagentRun>();
  readonly listeners = new Set<Listener>();
  publish(run: SubagentRun) {
    if (this.items.get(run.view.id) !== run) return;
    // Keep in-flight runs even when a session has a long history.
    const finished = [...this.items.values()].filter((r) => r.view.finishedAt);
    for (const old of finished.slice(0, -maxHistory))
      this.items.delete(old.view.id);
    for (const listener of this.listeners) {
      try {
        listener(run.snapshot());
      } catch {
        // An observer must not interrupt a running tool or prevent model cleanup.
      }
    }
  }
}

const sessions = new WeakMap<object, Runs>();
function runs(parent: object) {
  let value = sessions.get(parent);
  if (!value) sessions.set(parent, (value = new Runs()));
  return value;
}

export function listSubagents(parent: object) {
  return [...runs(parent).items.values()].map((run) => run.snapshot());
}

export function subscribeSubagents(parent: object, listener: Listener) {
  const listeners = runs(parent).listeners;
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function stopSubagent(parent: object, id: string) {
  const run = sessions.get(parent)?.items.get(id);
  if (!run || run.view.status !== "running") return false;
  run.stop();
  return true;
}

export function steerSubagent(parent: object, id: string, message: string) {
  const run = sessions.get(parent)?.items.get(id);
  if (!run || run.view.status !== "running" || !message.trim()) return false;
  run.steering.queueContent([new TextBlock(message.trim())]);
  run.append("steering", message.trim());
  return true;
}

/** Strands owns scheduling and result delivery. This view lives only as long as the parent. */
export class SubagentRun {
  readonly steering = new ChatTurnSteeringController("parent");
  readonly view: SubagentSnapshot;
  private readonly controller = new AbortController();
  readonly signal: AbortSignal;
  private readonly owner: Runs;
  private timer?: NodeJS.Timeout;
  private sequence = 0;
  private size = 0;
  private thinking = 0;

  constructor(
    context: ToolContext,
    info: Pick<SubagentSnapshot, "kind" | "name" | "query" | "model">,
  ) {
    const {
      agent,
      toolUse: { toolUseId },
    } = context;
    // Match the task ID returned by the SDK dispatch acknowledgement. A standalone
    // tool invocation outside a background-enabled agent has only a tool use ID.
    const tasks = agent.appState.get("strands.backgroundTasks") as
      { taskId: string; toolUseId: string; toolName: string }[] | undefined;
    const task = tasks?.findLast(
      (item) =>
        item.toolUseId === toolUseId && item.toolName === context.toolUse.name,
    );
    this.view = {
      ...info,
      query: redactText(info.query).slice(0, 4000),
      id: task?.taskId ?? toolUseId,
      toolUseId,
      startedAt: Date.now(),
      status: "running",
      thinkingTokens: 0,
      entries: [],
      truncated: false,
    };
    this.signal = AbortSignal.any([
      this.controller.signal,
      context.cancelSignal,
      agent.cancelSignal,
    ]);
    this.owner = runs(agent);
    this.owner.items.set(this.view.id, this);
    this.owner.publish(this);
  }

  snapshot(): SubagentSnapshot {
    return {
      ...this.view,
      entries: this.view.entries.map((entry) => ({
        ...entry,
        text: redactText(entry.text),
      })),
    };
  }

  append(type: Entry["type"], text: string, tool?: string, toolUseId?: string) {
    if (!text || this.view.status !== "running") return;
    if (type === "thinking") {
      this.thinking += text.length;
      this.view.thinkingTokens = Math.ceil(this.thinking / 4);
    }
    const entries = this.view.entries;
    const last = entries.at(-1);
    if ((type === "output" || type === "thinking") && last?.type === type)
      last.text += text;
    else
      entries.push({
        id: ++this.sequence,
        at: Date.now(),
        type,
        text,
        tool,
        toolUseId,
      });
    this.size += text.length;
    while (entries.length > 120 || this.size > maxCharacters) {
      this.view.truncated = true;
      const first = entries[0]!;
      if (entries.length === 1) {
        first.text = first.text.slice(-maxCharacters);
        this.size = first.text.length;
        break;
      }
      this.size -= entries.shift()!.text.length;
    }
    // Coalesce provider deltas before sending IPC updates or redrawing Ink.
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.owner.publish(this);
    }, 150);
  }

  stop() {
    this.view.status = "stopping";
    this.controller.abort();
    this.owner.publish(this);
  }

  finish(status: "failed" | "completed", tokens?: number) {
    clearTimeout(this.timer);
    this.steering.endTurn();
    this.view.status = this.signal.aborted ? "stopped" : status;
    this.view.finishedAt = Date.now();
    this.view.tokens = tokens;
    this.owner.publish(this);
  }
}
