import {
  createSignal,
  For,
  Show,
  onCleanup,
  onMount,
  createMemo,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import {
  ArrowLeft,
  Check,
  ChevronsUpDown,
  Ellipsis,
  FolderOpen,
  FolderPlus,
  History,
  Keyboard,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeft,
  Pin,
  Search,
  SquarePen,
  Sun,
  X,
} from "lucide-solid";
import { formatRelativeTime } from "../../vscode/webview/lib/format";
import HoomanLogo from "../../vscode/webview/components/HoomanLogo";
import {
  createSessionActions,
  SessionRename,
} from "../../vscode/webview/components/SessionActions";
import { openSessionRow, state } from "../../vscode/webview/store";
import {
  basename,
  project,
  projects,
  switchProject,
  closeProject,
  run,
  navigate,
  chooseProject,
  newChat,
} from "./controller";
import {
  changeTheme,
  destinations,
  folded,
  focusChat,
  history,
  keys,
  modifier,
  setPalette,
  setShortcuts,
  theme,
  themes,
  toggleSidebar,
} from "./workspace";

function ProjectPicker() {
  const [folders, setFolders] = createSignal(false);
  let button!: HTMLButtonElement;
  let picker!: HTMLDivElement;
  function close() {
    setFolders(false);
    button.focus();
  }
  return (
    <div
      ref={picker}
      class="relative"
      onFocusOut={(e) => {
        if (e.relatedTarget && !picker.contains(e.relatedTarget as Node))
          setFolders(false);
      }}
      onKeyDown={(e) => {
        if (!folders()) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const items = [
            ...picker.querySelectorAll<HTMLButtonElement>(
              ".folder-menu button",
            ),
          ];
          const i = items.indexOf(document.activeElement as HTMLButtonElement);
          items[
            (i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + items.length) %
              items.length
          ]?.focus();
        }
      }}
    >
      <button
        ref={button}
        class="nav folder"
        aria-label="Switch project"
        aria-expanded={folders()}
        title={project()?.cwd ?? "Projects"}
        onClick={() => setFolders(!folders())}
      >
        <FolderOpen size={17} />
        <Show when={!folded()}>
          <span class="truncate">{basename(project()?.cwd ?? "Projects")}</span>
          <ChevronsUpDown size={14} class="ml-auto" />
        </Show>
      </button>
      <Show when={folders()}>
        <div class="fixed inset-0 z-30" onClick={close} />
        <div
          class="folder-menu scroll-thin"
          role="group"
          aria-label="Open projects"
        >
          <For each={projects()}>
            {(p) => (
              <div class="flex items-center">
                <button
                  class="nav min-w-0 flex-1"
                  title={p.cwd}
                  aria-current={p.cwd === project()?.cwd}
                  onClick={() => {
                    close();
                    run(switchProject(p.cwd));
                  }}
                >
                  <FolderOpen size={15} />
                  <span class="min-w-0 text-left">
                    <span class="block truncate">{basename(p.cwd)}</span>
                    <span class="block truncate text-xs text-muted">
                      {p.cwd}
                    </span>
                  </span>
                  <Show when={p.cwd === project()?.cwd}>
                    <Check size={15} class="ml-auto text-accent" />
                  </Show>
                </button>
                <Show when={projects().length > 1}>
                  <button
                    class="icon"
                    title={"Close project " + p.cwd}
                    onClick={() => {
                      close();
                      run(closeProject(p));
                    }}
                  >
                    <X size={14} />
                  </button>
                </Show>
              </div>
            )}
          </For>
          <button
            class="nav"
            onClick={() => {
              close();
              run(chooseProject());
            }}
          >
            <FolderPlus size={16} />
            Open folder…
          </button>
        </div>
      </Show>
    </div>
  );
}

function Chats() {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60000);
  onCleanup(() => clearInterval(timer));
  const actions = createSessionActions("list");
  const chats = createMemo(() =>
    state.persistedSessions.filter(
      (r) => !r.archived && r.cwd === project()?.cwd,
    ),
  );
  const tabs = createMemo(
    () => new Map(state.tabs.map((t) => [t.sessionId, t])),
  );
  return (
    <div class="scroll-thin chat-list" aria-label="Project chats" role="region">
      <actions.Menu />
      <For each={[true, false]}>
        {(pinned) => {
          const group = createMemo(() =>
            chats().filter((row) => !!row.pinned === pinned),
          );
          return (
            <Show when={group().length}>
              <h2 class="recent-heading">
                {pinned ? "Pinned" : "Recent chats"}
              </h2>
              <For each={group()}>
                {(row) => {
                  const tab = () => tabs().get(row.sessionId);
                  const age = () =>
                    row.updatedAt &&
                    formatRelativeTime(row.updatedAt, now(), true);
                  const selected = () =>
                    row.sessionId === state.activeSessionId &&
                    state.route === "/chat" &&
                    !state.sessionsOpen;
                  return (
                    <div
                      class="recent group"
                      classList={{ selected: selected() }}
                      onContextMenu={(e) => actions.open(e, row)}
                    >
                      <Dynamic
                        component={
                          tab()?.busy
                            ? LoaderCircle
                            : pinned
                              ? Pin
                              : MessageSquare
                        }
                        size={14}
                        class={
                          tab()?.busy
                            ? "animate-spin text-accent"
                            : "text-muted"
                        }
                      />
                      <Show
                        when={actions.editing() === row.sessionId}
                        fallback={
                          <>
                            <button
                              class="truncate flex-1 text-left"
                              aria-current={selected()}
                              title={row.title}
                              onClick={() => openSessionRow(row)}
                            >
                              {row.title}
                            </button>
                            <Show
                              when={tab()?.unread || tab()?.pendingPermissions}
                            >
                              <span
                                class="activity-dot"
                                role="img"
                                aria-label={
                                  tab()?.pendingPermissions
                                    ? "Permission needed"
                                    : "Unread reply"
                                }
                              />
                            </Show>
                            <span class="chat-actions">
                              <Show when={!tab()?.busy && age()}>
                                <time
                                  datetime={row.updatedAt}
                                  title={new Date(
                                    row.updatedAt!,
                                  ).toLocaleString()}
                                >
                                  {age()}
                                </time>
                              </Show>
                              <button
                                title="Chat actions"
                                aria-label={"Actions for " + row.title}
                                class="icon"
                                onClick={(e) => actions.open(e, row)}
                              >
                                <Ellipsis size={15} />
                              </button>
                            </span>
                          </>
                        }
                      >
                        <SessionRename
                          target={row}
                          done={() => actions.rename(undefined)}
                        />
                      </Show>
                    </div>
                  );
                }}
              </For>
            </Show>
          );
        }}
      </For>
    </div>
  );
}

export default function Sidebar() {
  const [width, resize] = createSignal(
    Number(localStorage.getItem("sidebarWidth")) || 250,
  );
  const update = (value: number) => resize(Math.max(212, Math.min(380, value)));
  const save = () => localStorage.setItem("sidebarWidth", String(width()));
  const [drag, setDrag] = createSignal(false);
  onMount(() => window.addEventListener("keydown", keys));
  onCleanup(() => window.removeEventListener("keydown", keys));
  return (
    <aside
      aria-label="Workspace"
      class="sidebar"
      classList={{ folded: folded(), dragging: drag() }}
      style={{ "--width": width() + "px" }}
    >
      <div class="brand">
        <HoomanLogo class="text-accent h-7 w-7" />
        <strong>Hooman</strong>
        <button
          title={`Toggle sidebar (${modifier}+B)`}
          aria-expanded={!folded()}
          class="icon ml-auto"
          onClick={toggleSidebar}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <ProjectPicker />
      <button
        class="nav new"
        title={`New chat (${modifier}+N)`}
        aria-keyshortcuts={(modifier === "⌘" ? "Meta+" : "Control+") + "N"}
        aria-label="New chat"
        onClick={newChat}
      >
        <SquarePen size={16} />
        <span>New chat</span>
        <kbd aria-hidden="true" data-hint={modifier + " N"} />
      </button>
      <button
        class="nav"
        title={`Search chats and commands (${modifier}+K)`}
        aria-keyshortcuts={(modifier === "⌘" ? "Meta+" : "Control+") + "K"}
        aria-label="Search chats and commands"
        onClick={() => setPalette(true)}
      >
        <Search size={16} />
        <span>Search</span>
        <kbd aria-hidden="true" data-hint={modifier + " K"} />
      </button>
      <button
        class="nav"
        classList={{ selected: state.sessionsOpen }}
        title={`History (${modifier}+H)`}
        aria-keyshortcuts={(modifier === "⌘" ? "Meta+" : "Control+") + "H"}
        aria-label="History"
        onClick={history}
      >
        <History size={16} />
        <span>History</span>
        <kbd aria-hidden="true" data-hint={modifier + " H"} />
      </button>
      <Show when={state.route !== "/chat" || state.sessionsOpen}>
        <button class="nav" title="Back to chat" onClick={focusChat}>
          <ArrowLeft size={16} />
          <span>Back to chat</span>
        </button>
      </Show>
      <Show when={!folded()} fallback={<div class="flex-1" />}>
        <Chats />
      </Show>
      <nav class="utilities" aria-label="Manage workspace">
        <For each={destinations}>
          {([label, path, icon]) => (
            <button
              class="nav"
              aria-current={
                state.route.startsWith(path.replace("/global", ""))
                  ? "page"
                  : undefined
              }
              aria-label={label}
              title={label}
              onClick={() => run(navigate(path))}
            >
              <Dynamic component={icon} size={16} />
              <span>{label}</span>
            </button>
          )}
        </For>
        <div class="preferences">
          <div role="group" aria-label="Appearance">
            <For each={themes}>
              {(t, i) => (
                <button
                  class="icon"
                  title={t + " theme"}
                  aria-pressed={theme() === t}
                  onClick={() => changeTheme(t)}
                >
                  <Dynamic component={[Monitor, Sun, Moon][i()]} size={14} />
                </button>
              )}
            </For>
          </div>
          <button
            class="icon"
            title={`Keyboard shortcuts (${modifier}+/)`}
            onClick={() => setShortcuts(true)}
          >
            <Keyboard size={17} />
          </button>
        </div>
      </nav>
      <Show when={!folded()}>
        <div
          role="separator"
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          tabIndex={0}
          class="resize"
          aria-valuenow={width()}
          aria-valuemin={212}
          aria-valuemax={380}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(true);
          }}
          onPointerMove={(e) => {
            if (drag()) update(e.clientX);
          }}
          onLostPointerCapture={() => {
            setDrag(false);
            save();
          }}
          onDblClick={() => {
            update(250);
            save();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              update(width() + (e.key === "ArrowRight" ? 12 : -12));
              save();
            }
          }}
        />
      </Show>
    </aside>
  );
}
