import { createEffect, createSignal, onMount, Show, type JSX } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from "lucide-solid";
import {
  subagentMessages,
  type SubagentMessage,
} from "../../../core/subagents/transcript";
import type { SubagentSnapshot } from "../../../core/subagents/types";
import { sessionState, viewSubagent, type TranscriptItem } from "../store";
import Transcript from "./Transcript";
import { RunTime, StopSubagent } from "./Subagents";

function transcriptItems(messages: SubagentMessage[]): TranscriptItem[] {
  return messages.map(
    ({
      id,
      role,
      text,
      startedAt,
      finishedAt,
      tool,
      result,
      failed,
    }): TranscriptItem => {
      switch (role) {
        case "user":
        case "assistant":
          return { kind: role, id, text };
        case "thought":
          return {
            kind: "thought",
            id,
            text,
            startedAt,
            finishedAt: finishedAt ?? null,
          };
        case "error":
          return { kind: "error", id, message: text };
        case "tool": {
          let rawInput: unknown = text;
          try {
            rawInput = JSON.parse(text);
          } catch {
            /* A truncated preview is still readable. */
          }
          return {
            kind: "tool",
            id,
            title: tool!,
            rawInput,
            status: !finishedAt
              ? "in_progress"
              : failed
                ? "failed"
                : "completed",
            content: result
              ? [{ type: "content", content: { type: "text", text: result } }]
              : [],
            live: !finishedAt,
          };
        }
      }
    },
  );
}

export function TranscriptView(props: {
  title: string;
  subtitle: string;
  messages: SubagentMessage[];
  permissions?: Extract<TranscriptItem, { kind: "permission" }>[];
  truncated?: boolean;
  onClose: () => void;
  navigation?: JSX.Element;
  children: JSX.Element;
  onHandoff?: (text: string) => void;
  empty?: string;
}) {
  const [items, setItems] = createStore<TranscriptItem[]>([]);
  const [search, setSearch] = createSignal(false);
  let back!: HTMLButtonElement;
  // Preserve expanded tool cards and thoughts while deltas arrive.
  createEffect(() => setItems(reconcile(transcriptItems(props.messages))));
  function close() {
    props.onClose();
    queueMicrotask(() =>
      document
        .querySelector<HTMLTextAreaElement>(".chat-composer textarea")
        ?.focus(),
    );
  }
  onMount(() => {
    if (!props.empty) back.focus({ preventScroll: true });
  });
  return (
    <section
      class="absolute inset-0 z-10 flex min-h-0 flex-col bg-background text-foreground"
      aria-label={props.title + " transcript"}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.stopPropagation();
          e.preventDefault();
          setSearch(true);
        }
      }}
    >
      <header class="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
        <button
          ref={back}
          class="chat-action"
          aria-label="Back to chat"
          title="Back to chat (Esc)"
          onClick={close}
        >
          <ArrowLeft size={16} />
        </button>
        <div class="min-w-0 flex-1">
          <div class="truncate text-[13px] font-semibold">{props.title}</div>
          <div class="truncate text-[11.5px] text-muted">{props.subtitle}</div>
        </div>
        {props.navigation}
        <button
          class="chat-action"
          title="Find in transcript"
          aria-expanded={search()}
          onClick={() => setSearch(!search())}
        >
          <Search size={15} />
        </button>
      </header>
      <div class="feed relative flex min-h-0 flex-1 flex-col">
        <Show when={props.truncated}>
          <div class="py-1 text-center text-xs text-muted">
            Earlier activity trimmed
          </div>
        </Show>
        <Show when={!items.length && props.empty}>
          <div class="px-5 pt-5 text-center text-[13px] text-muted">
            {props.empty}
          </div>
        </Show>
        <Transcript
          readOnlyItems={items}
          permissions={props.permissions}
          onHandoff={props.onHandoff}
          searching={search()}
          closeSearch={() => {
            setSearch(false);
            back.focus();
          }}
        />
      </div>
      {props.children}
    </section>
  );
}

export default function SubagentTranscript(props: { run: SubagentSnapshot }) {
  const ids = () =>
    sessionState().items.flatMap((item) =>
      item.kind === "tool" && item.subagent ? [item.subagent.id] : [],
    );
  const index = () => ids().indexOf(props.run.id);
  function step(direction: number) {
    const all = ids();
    viewSubagent(all[(index() + direction + all.length) % all.length]);
  }

  return (
    <TranscriptView
      title={props.run.name}
      subtitle={
        "Subagent · Read only" +
        (props.run.model ? " · " + props.run.model : "")
      }
      messages={subagentMessages(props.run)}
      truncated={props.run.truncated}
      onClose={() => viewSubagent()}
      navigation={
        <Show when={ids().length > 1}>
          <button
            type="button"
            class="chat-action"
            title="Previous subagent"
            onClick={() => step(-1)}
          >
            <ChevronLeft size={15} />
          </button>
          <span class="text-[11.5px] tabular-nums text-muted">
            {index() + 1}/{ids().length}
          </span>
          <button
            type="button"
            class="chat-action"
            title="Next subagent"
            onClick={() => step(1)}
          >
            <ChevronRight size={15} />
          </button>
        </Show>
      }
    >
      <footer class="flex min-h-11 items-center gap-2 border-t border-border px-3 py-2 text-[12px]">
        <div class="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
          <span class="inline-flex items-center gap-1.5 capitalize text-foreground">
            <span
              class="size-1.5 rounded-full"
              classList={{
                "bg-accent animate-pulse": !props.run.finishedAt,
                "bg-success": props.run.status === "completed",
                "bg-error": props.run.status === "failed",
                "bg-muted": props.run.status === "stopped",
              }}
            />
            {props.run.status}
          </span>
          <RunTime run={props.run} />
          <Show when={props.run.thinkingTokens}>
            ~{props.run.thinkingTokens.toLocaleString()} thinking tokens
          </Show>
          <Show when={props.run.tokens}>
            {props.run.tokens?.toLocaleString()} total tokens
          </Show>
        </div>
        <StopSubagent run={props.run} />
      </footer>
    </TranscriptView>
  );
}
