import { createSignal, For, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { post } from "../lib/vscode-api";
import { closeTab, state } from "../store";

type Target = { sessionId: string; title: string; pending?: boolean };

export function createSessionActions(surface: "list" | "tab") {
  const [editing, rename] = createSignal<string>();
  const [menu, setMenu] = createSignal<{
    target: Target;
    x: number;
    y: number;
  }>();
  function open(event: MouseEvent, target: Target) {
    event.preventDefault();
    event.stopPropagation();
    if (surface === "tab" && !target.pending)
      post({ type: "refreshSessionRows" });
    setMenu({ target, x: event.clientX, y: event.clientY });
  }
  function Menu() {
    return (
      <Show when={menu()} keyed>
        {({ target, x, y }) => {
          const { sessionId } = target;
          const row = () =>
            state.persistedSessions.find((s) => s.sessionId === sessionId);
          const actions = () => {
            const items = new Map<string, () => void>();
            const saved = row();
            if (!target.pending) items.set("Rename", () => rename(sessionId));
            if (saved) {
              items.set(saved.pinned ? "Unpin" : "Pin", () =>
                post({
                  type: "updateSession",
                  sessionId,
                  pinned: !saved.pinned,
                }),
              );
              items.set(saved.archived ? "Restore" : "Archive", () =>
                post({
                  type: "updateSession",
                  sessionId,
                  archived: !saved.archived,
                }),
              );
            }
            items.set("Copy title", () =>
              post({ type: "copySessionText", text: target.title }),
            );
            if (!target.pending)
              items.set("Copy session ID", () =>
                post({ type: "copySessionText", text: sessionId }),
              );
            if (surface === "tab") {
              items.set("Close tab", () => closeTab(sessionId));
              if (state.tabs.length > 1)
                items.set("Close other tabs", () =>
                  post({ type: "closeOtherTabs", sessionId }),
                );
            }
            if (!target.pending)
              items.set("Delete session…", () =>
                post({ type: "deleteSession", sessionId, title: target.title }),
              );
            return items;
          };
          return (
            <Portal>
              <div
                class="fixed inset-0 z-[100]"
                onPointerDown={() => setMenu(undefined)}
              >
                <div
                  role="menu"
                  aria-label="Session actions"
                  ref={(el) =>
                    queueMicrotask(() => {
                      el.style.left = `${Math.max(0, Math.min(x, innerWidth - el.offsetWidth))}px`;
                      el.style.top = `${Math.max(0, Math.min(y, innerHeight - el.offsetHeight))}px`;
                      el.querySelector("button")?.focus();
                    })
                  }
                  class="fixed flex max-h-full min-w-36 flex-col overflow-auto rounded-md border border-border bg-panel p-1 text-[12px] shadow-lg"
                  onPointerDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setMenu(undefined);
                    }
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      const buttons = [
                        ...e.currentTarget.querySelectorAll("button"),
                      ];
                      buttons[
                        (buttons.indexOf(
                          document.activeElement as HTMLButtonElement,
                        ) +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          buttons.length) %
                          buttons.length
                      ]?.focus();
                    }
                  }}
                >
                  <For each={[...actions().keys()]}>
                    {(label) => (
                      <button
                        role="menuitem"
                        class="rounded px-2 py-1 text-left hover:bg-list-active-bg focus:bg-list-active-bg"
                        onClick={() => {
                          setMenu(undefined);
                          actions().get(label)?.();
                        }}
                      >
                        {label}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </Portal>
          );
        }}
      </Show>
    );
  }
  return { editing, rename, open, Menu };
}

export function SessionRename(props: { target: Target; done: () => void }) {
  const initialTitle = props.target.title;
  return (
    <input
      aria-label="Session title"
      value={initialTitle}
      ref={(el) =>
        queueMicrotask(() => {
          el.focus();
          el.select();
        })
      }
      class="min-w-0 flex-1 rounded border border-focus bg-input px-1 text-input-foreground"
      onClick={(e) => e.stopPropagation()}
      onBlur={props.done}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (e.key === "Escape") props.done();
        if (e.key === "Enter") {
          e.preventDefault();
          const title = e.currentTarget.value.trim();
          if (title) {
            post({
              type: "updateSession",
              sessionId: props.target.sessionId,
              title,
            });
            props.done();
          }
        }
      }}
    />
  );
}
