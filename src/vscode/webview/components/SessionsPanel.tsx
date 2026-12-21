import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import {
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Ellipsis,
  Archive,
  X,
} from "lucide-solid";
import { createSessionActions, SessionRename } from "./SessionActions";
import type { SessionRowInfo } from "../../src/shared/protocol";
import {
  closeSessionsPanel,
  newChatFromPanel,
  openSessionRow,
  state,
} from "../store";
import { dateGroupLabel, formatRelativeTime } from "../lib/format";

/** Group order for the history list; anything unknown sorts last. */
const GROUP_ORDER = ["Pinned", "Today", "Yesterday", "Last 7 days", "Older"];

/**
 * Custom-rendered session history overlay covering the chat, opened from the
 * title-bar history button. Grouped by day, searchable, with
 * the ongoing session marked (spinner while a turn runs), click-to-open and
 * session actions per row, and a New chat action.
 */
export default function SessionsPanel() {
  const actions = createSessionActions("list");
  const [archived, showArchived] = createSignal(false);
  const [query, setQuery] = createSignal("");
  let searchRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (state.sessionsOpen) {
      setQuery("");
      queueMicrotask(() => searchRef?.focus());
    }
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.key === "Escape" &&
      state.sessionsOpen &&
      !document.querySelector("dialog[open]")
    ) {
      event.preventDefault();
      closeSessionsPanel();
    }
  };
  window.addEventListener("keydown", onKeyDown);
  onCleanup(() => window.removeEventListener("keydown", onKeyDown));

  const groups = createMemo(() => {
    const needle = query().trim().toLowerCase();
    const filtered = needle
      ? state.persistedSessions.filter((row) =>
          row.title.toLowerCase().includes(needle),
        )
      : state.persistedSessions;
    const byLabel = new Map<string, SessionRowInfo[]>();
    for (const row of filtered) {
      if (row.archived !== archived()) continue;
      const label = row.pinned ? "Pinned" : dateGroupLabel(row.updatedAt);
      const bucket = byLabel.get(label);
      if (bucket) {
        bucket.push(row);
      } else {
        byLabel.set(label, [row]);
      }
    }
    return byLabel;
  });

  return (
    <Show when={state.sessionsOpen}>
      <div class="absolute inset-0 z-40 flex flex-col bg-background">
        <div class="flex items-center gap-1.5 border-b border-border px-3 py-2">
          <span class="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
            {archived() ? "Archived sessions" : "Sessions"}
          </span>
          <actions.Menu />
          <button
            class="btn btn-ghost"
            title={archived() ? "Show sessions" : "Show archived sessions"}
            aria-pressed={archived()}
            onClick={() => showArchived(!archived())}
          >
            <Archive size={13} />
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            title="Start a new chat"
            onClick={() => newChatFromPanel()}
          >
            <Plus size={11} />
            New chat
          </button>
          <button
            type="button"
            class="shrink-0 rounded p-1 text-muted hover:bg-panel hover:text-foreground"
            title="Close (Esc)"
            onClick={() => closeSessionsPanel()}
          >
            <X size={14} />
          </button>
        </div>
        <div class="px-3 pt-2">
          <div class="field-control flex items-center gap-1.5 focus-within:border-focus">
            <Search size={12} class="shrink-0 text-muted" />
            <input
              ref={searchRef}
              type="text"
              aria-label="Search sessions"
              class="min-w-0 flex-1 border-none bg-transparent text-[12.5px] text-input-foreground outline-none placeholder:text-muted"
              placeholder="Search sessions…"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 pt-1 scroll-thin">
          <Show
            when={groups().size > 0}
            fallback={
              <div class="flex flex-col items-center gap-2 px-4 py-8 text-center text-[12.5px] text-muted">
                <Show
                  when={query().trim()}
                  fallback={
                    <span>
                      {archived()
                        ? "No archived sessions."
                        : "No saved sessions yet."}
                    </span>
                  }
                >
                  <span>No sessions match "{query().trim()}".</span>
                </Show>
              </div>
            }
          >
            <For each={GROUP_ORDER.filter((label) => groups().has(label))}>
              {(group) => (
                <div>
                  <div class="px-2 pb-0.5 pt-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">
                    {group}
                  </div>
                  <For each={groups().get(group)}>
                    {(row) => (
                      <div
                        class="group flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-list-active-bg hover:text-list-active-fg"
                        onContextMenu={(e) => actions.open(e, row)}
                        onClick={() => openSessionRow(row)}
                      >
                        <span class="flex w-4 shrink-0 items-center justify-center">
                          <Show
                            when={row.busy}
                            fallback={
                              <Show
                                when={row.current}
                                fallback={
                                  <MessageSquare size={13} class="text-muted" />
                                }
                              >
                                <span class="h-2 w-2 rounded-full bg-success" />
                              </Show>
                            }
                          >
                            <Loader2
                              size={13}
                              class="animate-spin text-accent"
                            />
                          </Show>
                        </span>
                        <Show
                          when={actions.editing() === row.sessionId}
                          fallback={
                            <button
                              type="button"
                              class="min-w-0 flex-1 truncate text-left"
                              title={row.title}
                            >
                              {row.title}
                            </button>
                          }
                        >
                          <SessionRename
                            target={row}
                            done={() => actions.rename(undefined)}
                          />
                        </Show>
                        <span class="shrink-0 text-[11px] text-muted group-hover:hidden">
                          {row.busy
                            ? "running…"
                            : row.current
                              ? "current"
                              : row.updatedAt
                                ? formatRelativeTime(row.updatedAt)
                                : ""}
                        </span>
                        <button
                          type="button"
                          class="shrink-0 rounded p-1 text-muted opacity-0 hover:bg-panel group-hover:opacity-100 focus:opacity-100"
                          title="Session actions"
                          onClick={(event) => {
                            event.stopPropagation();
                            actions.open(event, row);
                          }}
                        >
                          <Ellipsis size={12} />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </Show>
  );
}
