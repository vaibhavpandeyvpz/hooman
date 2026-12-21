import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  onMount,
  onCleanup,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import {
  CornerDownLeft,
  Folder,
  MessageSquare,
  Palette as Paint,
  Search,
  X,
} from "lucide-solid";
import { openSessionRow, state } from "../../vscode/webview/store";
import { basename, projects, run, switchProject } from "./controller";
import {
  actions,
  changeTheme,
  modifier,
  setPalette,
  themes,
  type Action,
} from "./workspace";

export default function Palette() {
  let dialog!: HTMLDialogElement;
  let results!: HTMLDivElement;
  const [query, setQuery] = createSignal("");
  const [index, select] = createSignal(0);
  const matches = createMemo(() => {
    const words = query().trim().toLowerCase().split(/\s+/);
    const rows: Action[] = [
      ...state.persistedSessions
        .filter(
          (s) =>
            !s.archived &&
            (!!query().trim() || s.sessionId !== state.activeSessionId),
        )
        .map((s) => ({
          label: s.title,
          detail: basename(s.cwd ?? ""),
          icon: MessageSquare,
          run: () => openSessionRow(s),
        })),
      ...projects().map((p) => ({
        label: basename(p.cwd),
        detail: p.cwd,
        icon: Folder,
        run: () => run(switchProject(p.cwd)),
      })),
      ...actions().filter(
        (a) => !a.disabled && a.key !== "K" && a.detail !== "Open tab",
      ),
      ...themes.map((t) => ({
        label: t + " theme",
        icon: Paint,
        run: () => changeTheme(t),
      })),
    ];
    const filtered = rows.filter((a) =>
      words.every((word) =>
        (a.label + " " + (a.detail ?? "")).toLowerCase().includes(word),
      ),
    );
    return query().trim()
      ? filtered.sort(
          (a, b) =>
            Number(b.label.toLowerCase().startsWith(words[0])) -
              Number(a.label.toLowerCase().startsWith(words[0])) ||
            Number(!!a.detail) - Number(!!b.detail),
        )
      : [
          ...filtered.filter((r) => r.detail).slice(0, 5),
          ...filtered.filter((r) => !r.detail),
        ];
  });
  const current = () => Math.min(index(), matches().length - 1);
  function close() {
    dialog.close();
    setPalette(false);
  }
  function execute(action?: Action) {
    if (!action) return;
    close();
    action.run();
  }
  onMount(() => dialog.showModal());
  onCleanup(() => dialog.close());
  createEffect(() => {
    const selected = current();
    queueMicrotask(() =>
      results.children[selected]?.scrollIntoView({ block: "nearest" }),
    );
  });
  return (
    <dialog
      ref={dialog}
      class="palette"
      aria-label="Quick search"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog) close();
      }}
    >
      <div class="search-input">
        <Search size={18} />
        <input
          autofocus
          role="combobox"
          aria-label="Search chats, projects and commands"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="matches"
          aria-activedescendant={
            current() < 0 ? undefined : "match-" + current()
          }
          placeholder="Search chats, projects and commands…"
          value={query()}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            select(0);
            results.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              execute(matches()[current()]);
            }
            if (["ArrowDown", "ArrowUp"].includes(e.key) && matches().length) {
              e.preventDefault();
              select(
                (current() +
                  (e.key === "ArrowDown" ? 1 : -1) +
                  matches().length) %
                  matches().length,
              );
            }
          }}
        />
        <button class="icon" title="Close search" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div
        class="scroll-thin results"
        ref={results}
        id="matches"
        role="listbox"
        aria-label="Results"
      >
        <For
          each={matches()}
          fallback={
            <div role="status" class="p-6 text-center text-muted">
              No matching chats, projects or commands
            </div>
          }
        >
          {(item, i) => (
            <div
              id={"match-" + i()}
              role="option"
              aria-selected={current() === i()}
              class="nav"
              onPointerMove={() => select(i())}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execute(item)}
            >
              <Dynamic component={item.icon} size={16} />
              <span class="truncate">{item.label}</span>
              <Show when={item.detail}>
                <span class="ml-auto truncate text-xs text-muted max-w-[50%]">
                  {item.detail}
                </span>
              </Show>
              <Show when={item.key}>
                <kbd>
                  {modifier} {item.key}
                </kbd>
              </Show>
            </div>
          )}
        </For>
      </div>
      <div class="search-footer">
        <kbd>↑ ↓</kbd> Navigate <CornerDownLeft size={13} /> Open <kbd>Esc</kbd>{" "}
        Close
      </div>
    </dialog>
  );
}
