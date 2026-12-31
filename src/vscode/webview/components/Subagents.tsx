import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  GitBranch,
  LoaderCircle,
  Square,
  X,
} from "lucide-solid";
import type { SubagentSnapshot } from "../../../core/subagents/types";
import { sessionState, stopSubagent, viewSubagent } from "../store";
import { formatDuration } from "../lib/format";

export function StopSubagent(props: { run: SubagentSnapshot }) {
  return (
    <Show when={!props.run.finishedAt}>
      <button
        type="button"
        class="chat-action gap-1 text-[12px] hover:text-error disabled:opacity-50"
        aria-label={"Stop " + props.run.name}
        disabled={props.run.status !== "running"}
        onClick={() => stopSubagent(props.run.id)}
      >
        <Square size={11} />{" "}
        {props.run.status === "stopping" ? "Stopping…" : "Stop"}
      </button>
    </Show>
  );
}

export function RunTime(props: { run: SubagentSnapshot }) {
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    if (props.run.finishedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });
  return (
    <span class="shrink-0 tabular-nums text-muted">
      {formatDuration(
        Math.max(0, (props.run.finishedAt ?? now()) - props.run.startedAt),
      )}
    </span>
  );
}

export function SubagentCard(props: { run: SubagentSnapshot }) {
  const status = () => props.run.status;
  const activity = () => {
    const event = props.run.entries.at(-1);
    if (status() !== "running" || !event) return status();
    if (event.type === "call") return event.tool;
    return event.type === "output"
      ? "Writing"
      : event.type === "thinking"
        ? "Thinking"
        : "Working";
  };
  const icon = () =>
    status() === "completed"
      ? Check
      : status() === "stopped"
        ? CircleSlash
        : status() === "failed"
          ? X
          : LoaderCircle;
  return (
    <div
      class="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-[12.5px]"
      classList={{ "border border-border": !!props.run.finishedAt }}
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1.5 text-left hover:bg-list-hover-bg"
        onClick={() => viewSubagent(props.run.id)}
        title={props.run.query}
      >
        <Show when={icon()} keyed>
          {(Icon) => (
            <Icon
              size={14}
              class={`shrink-0 ${props.run.finishedAt ? (status() === "failed" ? "text-error" : status() === "completed" ? "text-success" : "text-muted") : "animate-spin text-accent"}`}
            />
          )}
        </Show>
        <span class="min-w-0 flex-1">
          <span class="flex items-baseline gap-2">
            <span class="truncate font-medium">{props.run.name}</span>
            <span class="truncate text-[11.5px] text-muted">{activity()}</span>
          </span>
          <span class="mt-0.5 block truncate text-[12px] text-muted">
            {props.run.query}
          </span>
        </span>
        <RunTime run={props.run} />
        <ChevronRight size={13} class="shrink-0 text-muted" />
      </button>
      <StopSubagent run={props.run} />
    </div>
  );
}

export function activeSubagents() {
  return sessionState().items.filter(
    (item) =>
      item.kind === "tool" && item.subagent && !item.subagent.finishedAt,
  );
}

export default function SubagentsBar() {
  const active = createMemo(activeSubagents);
  const [collapsed, collapse] = createSignal(false);
  return (
    <Show when={active().length}>
      <section
        class="mx-2.5 mb-1.5 rounded-lg border border-border bg-panel"
        aria-label="Running subagents"
      >
        <button
          type="button"
          class="flex w-full items-center gap-2 px-3 py-2 text-[12.5px] font-medium"
          aria-expanded={!collapsed()}
          onClick={() => collapse(!collapsed())}
        >
          <GitBranch size={14} class="text-accent" /> Subagents
          <span class="mr-auto text-[11.5px] font-normal text-muted">
            {active().length} active
          </span>
          {collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
        <Show when={!collapsed()}>
          <div class="scroll-thin max-h-44 divide-y divide-border overflow-y-auto border-t border-border">
            <For each={active()}>
              {(item) =>
                item.kind === "tool" && <SubagentCard run={item.subagent!} />
              }
            </For>
          </div>
        </Show>
      </section>
    </Show>
  );
}
