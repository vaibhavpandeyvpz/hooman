import {
  createSignal,
  For,
  Show,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { diffLines } from "diff";
import {
  ArrowLeft,
  ChevronDown,
  Ellipsis,
  FolderOpen,
  FolderPlus,
  GitFork,
  History,
  KeyRound,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  Pin,
  Plug,
  Settings2,
  Sparkles,
  SquarePen,
  X,
} from "lucide-solid";
import ToolCard from "../../vscode/webview/components/ToolCard";
import UsageFooter from "../../vscode/webview/components/UsageFooter";
import BackgroundJobsBar from "../../vscode/webview/components/BackgroundJobsBar";
import type { HostCommand } from "../../vscode/webview/components/Composer";
import ChatApp from "../../vscode/webview/App";
import HoomanLogo from "../../vscode/webview/components/HoomanLogo";
import {
  createSessionActions,
  SessionRename,
} from "../../vscode/webview/components/SessionActions";
import {
  state,
  openLink,
  openSessionRow,
  openSessionsPanel,
  sessionState,
  closeTab,
  forkChatFromPanel,
  setConfigOption,
} from "../../vscode/webview/store";
import { flattenSelectOptions } from "../../vscode/webview/lib/config-options";
import {
  basename,
  project,
  projects,
  switchProject,
  closeProject,
  pending,
  error,
  setError,
  run,
  navigate,
  chooseProject,
  newChat,
  image,
  setImage,
  secret,
  setSecret,
  diff,
  setDiff,
  picker,
  setPicker,
  start,
} from "./controller";

const destinations = [
  ["Skills", "/skills", Sparkles],
  ["MCP servers", "/mcp/global", Plug],
  ["Vault", "/vault", KeyRound],
  ["Settings", "/config/global", Settings2],
] as const;

function Sidebar() {
  const [folded, setFolded] = createSignal(
    localStorage.getItem("collapsed") === "true",
  );
  const [folders, setFolders] = createSignal(false);
  let projectButton!: HTMLButtonElement;
  const actions = createSessionActions("list");
  const toggle = () => {
    setFolded(!folded());
    localStorage.setItem("collapsed", String(folded()));
  };
  function history() {
    run(navigate("/chat"));
    openSessionsPanel();
  }
  function keys(e: KeyboardEvent) {
    if (
      (!e.ctrlKey && !e.metaKey) ||
      e.altKey ||
      document.querySelector("dialog[open]")
    )
      return;
    switch (e.key.toLowerCase()) {
      case "n":
        newChat();
        break;
      case "b":
        toggle();
        break;
      case "h":
        history();
        break;
      case "o":
        run(chooseProject());
        break;
      case ",":
        run(navigate("/config/global"));
        break;
      case "w":
        if (state.activeSessionId && state.route === "/chat")
          closeTab(state.activeSessionId);
        else run(navigate("/chat"));
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  onMount(() => window.addEventListener("keydown", keys));
  onCleanup(() => window.removeEventListener("keydown", keys));
  const chats = () =>
    state.persistedSessions.filter(
      (r) => !r.archived && r.cwd === project()?.cwd,
    );
  return (
    <aside class="sidebar" classList={{ folded: folded() }}>
      <div class="brand">
        <HoomanLogo class="text-accent h-6 w-6" />
        <strong>Hooman</strong>
        <button
          title="Toggle sidebar (Ctrl+B)"
          class="icon ml-auto"
          onClick={toggle}
        >
          <PanelLeft size={16} />
        </button>
      </div>
      <div
        class="relative"
        onKeyDown={(e) => {
          if (e.key === "Escape" && folders()) {
            setFolders(false);
            projectButton.focus();
            e.stopPropagation();
          }
        }}
      >
        <button
          ref={projectButton}
          class="nav folder"
          aria-label="Switch project"
          aria-expanded={folders()}
          title={project()?.cwd ?? "Projects"}
          onClick={() => setFolders(!folders())}
        >
          <FolderOpen size={16} />
          <Show when={!folded()}>
            <span class="truncate">
              {basename(project()?.cwd ?? "Projects")}
            </span>
            <ChevronDown size={13} class="ml-auto" />
          </Show>
        </button>
        <Show when={folders()}>
          <div class="fixed inset-0 z-30" onClick={() => setFolders(false)} />
          <div class="folder-menu">
            <For each={projects()}>
              {(p) => (
                <div class="flex items-center">
                  <button
                    class="nav min-w-0 flex-1"
                    title={p.cwd}
                    onClick={() => {
                      setFolders(false);
                      run(switchProject(p.cwd));
                    }}
                  >
                    <FolderOpen size={15} />
                    <span class="truncate">{p.cwd}</span>
                  </button>
                  <Show when={projects().length > 1}>
                    <button
                      class="icon"
                      title="Close project"
                      onClick={() => {
                        setFolders(false);
                        run(closeProject(p));
                      }}
                    >
                      <X size={13} />
                    </button>
                  </Show>
                </div>
              )}
            </For>
            <button
              class="nav text-accent"
              onClick={() => {
                setFolders(false);
                run(chooseProject());
              }}
            >
              <FolderPlus size={15} />
              Open folder…
            </button>
          </div>
        </Show>
      </div>
      <button
        class="nav new"
        title="New chat (Ctrl+N)"
        aria-label="New chat"
        onClick={newChat}
      >
        <SquarePen size={16} />
        <span>New chat</span>
        <kbd>Ctrl N</kbd>
      </button>
      <button
        class="nav"
        title="History (Ctrl+H)"
        aria-label="History"
        onClick={history}
      >
        <History size={16} />
        <span>History</span>
        <kbd>Ctrl H</kbd>
      </button>
      <Show when={state.route !== "/chat" || state.sessionsOpen}>
        <button
          class="nav"
          title="Back to chat"
          onClick={() => run(navigate("/chat"))}
        >
          <ArrowLeft size={16} />
          <span>Back to chat</span>
        </button>
      </Show>
      <div class="flex min-h-0 flex-1 flex-col">
        <Show when={!folded()}>
          <div class="recent-heading">
            Recent chats
            <button
              title="Fork active chat"
              class="icon"
              disabled={!state.activeSessionId || sessionState().busy}
              onClick={() => {
                run(navigate("/chat"));
                forkChatFromPanel();
              }}
            >
              <GitFork size={14} />
            </button>
          </div>
          <div class="scroll-thin min-h-0 overflow-y-auto">
            <actions.Menu />
            <For each={chats()}>
              {(row) => (
                <div
                  class="recent group"
                  classList={{
                    selected:
                      row.sessionId === state.activeSessionId &&
                      state.route === "/chat",
                  }}
                  onContextMenu={(e) => actions.open(e, row)}
                >
                  <Dynamic
                    component={
                      row.busy ? LoaderCircle : row.pinned ? Pin : MessageSquare
                    }
                    size={13}
                    class={row.busy ? "animate-spin text-accent" : "text-muted"}
                  />
                  <Show
                    when={actions.editing() === row.sessionId}
                    fallback={
                      <>
                        <button
                          class="truncate flex-1 text-left"
                          title={row.title}
                          onClick={() => {
                            run(navigate("/chat"));
                            openSessionRow(row);
                          }}
                        >
                          {row.title}
                        </button>
                        <button
                          title="Chat actions"
                          class="opacity-0 group-hover:opacity-100 focus:opacity-100"
                          onClick={(e) => actions.open(e, row)}
                        >
                          <Ellipsis size={15} />
                        </button>
                      </>
                    }
                  >
                    <SessionRename
                      target={row}
                      done={() => actions.rename(undefined)}
                    />
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
      <div class="border-t border-border pt-2">
        <For each={destinations}>
          {([label, path, icon]) => (
            <button
              class="nav"
              classList={{
                selected: state.route.startsWith(path.replace("/global", "")),
              }}
              aria-label={label}
              title={label}
              onClick={() => run(navigate(path))}
            >
              <Dynamic component={icon} size={16} />
              <span>{label}</span>
            </button>
          )}
        </For>
      </div>
    </aside>
  );
}
function Modal(props: {
  title: string;
  close: () => void;
  children: JSX.Element;
  wide?: boolean;
}) {
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  return (
    <dialog
      ref={dialog}
      classList={{ wide: props.wide }}
      onCancel={props.close}
    >
      <div class="flex items-center border-b border-border p-3 gap-4">
        <strong class="flex-1 truncate">{props.title}</strong>
        <button class="icon" title="Close" onClick={props.close}>
          <X size={15} />
        </button>
      </div>
      <div class="scroll-thin overflow-auto max-h-[70vh] p-4">
        {props.children}
      </div>
    </dialog>
  );
}
const [inspector, setInspector] = createSignal<"status" | "tasks" | "tools">();
function configure(id: string, arg: string) {
  const option = sessionState().configOptions.find((o) => o.id === id);
  if (!option) {
    setError("This option is unavailable in the active chat.");
    return;
  }
  if (option.type === "boolean") {
    if (arg && !["on", "off"].includes(arg)) {
      setError("Use /yolo on or /yolo off.");
      return;
    }
    setConfigOption(id, arg ? arg === "on" : !option.currentValue, true);
    return;
  }
  const selected = flattenSelectOptions(option.options).find((o) =>
    [o.name, o.value].some(
      (value) => value.toLowerCase() === arg.toLowerCase(),
    ),
  );
  if (arg && selected) setConfigOption(id, selected.value);
  else setPicker(id);
}

const commands: HostCommand[] = [
  {
    name: "config",
    description: "Open settings",
    run: () => run(navigate("/config/global")),
  },
  {
    name: "sessions",
    description: "Browse saved sessions",
    run: openSessionsPanel,
  },
  { name: "new", description: "Start a new chat", run: newChat },
  {
    name: "tasks",
    description: "Manage background jobs",
    run: () => setInspector("tasks"),
  },
  {
    name: "tools",
    description: "Inspect tool calls",
    run: () => setInspector("tools"),
  },
  {
    name: "status",
    description: "View session details",
    run: () => setInspector("status"),
  },
  ...["model", "mode", "effort", "yolo"].map((name) => ({
    name,
    description:
      name === "yolo" ? "Auto-approve tools (on or off)" : "Choose " + name,
    run: (arg: string) => configure(name, arg),
  })),
];

function Dialogs() {
  const models = () => {
    const option = sessionState().configOptions.find((o) => o.id === picker());
    return option?.type === "select"
      ? flattenSelectOptions(option.options)
      : [];
  };
  return (
    <>
      <Show when={secret()} keyed>
        {(s) => {
          function finish(value?: string) {
            setSecret(undefined);
            s.resolve(value);
          }
          return (
            <Modal title={"New value for " + s.name} close={() => finish()}>
              <form
                class="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  finish(String(new FormData(e.currentTarget).get("value")));
                }}
              >
                <input
                  class="field-control flex-1"
                  name="value"
                  aria-label="Value"
                  type="password"
                  required
                  autofocus
                  autocomplete="new-password"
                />
                <button class="btn btn-primary">Save</button>
              </form>
            </Modal>
          );
        }}
      </Show>
      <Show when={image()} keyed>
        {(a) => (
          <Modal wide title={a.name} close={() => setImage(undefined)}>
            <Show
              when={a.kind === "image"}
              fallback={
                <a
                  class="btn btn-secondary"
                  download={a.name}
                  href={"data:application/octet-stream;base64," + a.data}
                >
                  Save attachment
                </a>
              }
            >
              <img
                alt={a.name}
                class="mx-auto"
                src={"data:" + a.mimeType + ";base64," + a.data}
              />
            </Show>
          </Modal>
        )}
      </Show>
      <Show when={inspector()} keyed>
        {(kind) => (
          <Modal
            wide
            title={
              kind === "tasks"
                ? "Background jobs"
                : kind === "tools"
                  ? "Tool activity"
                  : "Session details"
            }
            close={() => setInspector(undefined)}
          >
            <Show when={kind === "tasks"}>
              <Show
                when={sessionState().shellJobs.length}
                fallback="No running jobs."
              >
                <BackgroundJobsBar />
              </Show>
            </Show>
            <Show when={kind === "tools"}>
              <div class="flex flex-col gap-2">
                <For
                  each={sessionState()
                    .items.filter((i) => i.kind === "tool")
                    .reverse()}
                  fallback="No tool calls yet."
                >
                  {(item) => <ToolCard item={item} />}
                </For>
              </div>
            </Show>
            <Show when={kind === "status"}>
              <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-xs mb-4">
                <dt class="text-muted">Project</dt>
                <dd>{project()?.cwd}</dd>
                <dt class="text-muted">Session</dt>
                <dd>{state.activeSessionId}</dd>
                <For each={sessionState().configOptions}>
                  {(o) => (
                    <>
                      <dt class="text-muted">{o.name}</dt>
                      <dd>{String(o.currentValue)}</dd>
                    </>
                  )}
                </For>
                <dt class="text-muted">Tool calls</dt>
                <dd>
                  {sessionState().items.filter((i) => i.kind === "tool").length}
                </dd>
                <dt class="text-muted">Pending edits</dt>
                <dd>{sessionState().edits.length}</dd>
              </dl>
              <UsageFooter />
            </Show>
          </Modal>
        )}
      </Show>
      <Show when={picker()}>
        <Modal title={"Choose " + picker()} close={() => setPicker(undefined)}>
          <For each={models()}>
            {(o) => (
              <button
                class="nav"
                onClick={() => {
                  setConfigOption(picker()!, o.value);
                  setPicker(undefined);
                }}
              >
                {o.name}
              </button>
            )}
          </For>
        </Modal>
      </Show>
      <Show when={diff()} keyed>
        {(file) => (
          <Modal wide title={file.path} close={() => setDiff(undefined)}>
            <pre class="text-xs">
              <For
                each={
                  diffLines(file.oldText ?? "", file.newText, {
                    timeout: 400,
                  }) ?? []
                }
                fallback="Preview unavailable for this file."
              >
                {(part) => (
                  <div
                    class={
                      part.added
                        ? "bg-success/10 text-success"
                        : part.removed
                          ? "bg-error/10 text-error"
                          : "text-muted"
                    }
                  >
                    {part.value
                      .replace(/\n$/, "")
                      .split("\n")
                      .map(
                        (line) =>
                          (part.added ? "+ " : part.removed ? "− " : "  ") +
                          line,
                      )
                      .join("\n")}
                  </div>
                )}
              </For>
            </pre>
            <Show when={file.path.endsWith(".plan.md")}>
              <button
                class="btn btn-primary mt-3"
                onClick={() => {
                  setDiff(undefined);
                  openLink(file.path);
                }}
              >
                Open plan
              </button>
            </Show>
          </Modal>
        )}
      </Show>
    </>
  );
}
export default function App() {
  return (
    <div class="flex h-full min-h-0">
      <Show when={state.route !== "/" && project()}>
        <Sidebar />
      </Show>
      <main
        class="min-w-0 flex-1 h-full flex flex-col"
        classList={{
          chat: state.route === "/chat",
          setup: state.route === "/",
        }}
      >
        <Show
          when={
            state.route === "/" ||
            state.activeSessionId ||
            state.route !== "/chat"
          }
          fallback={
            <div class="grid h-full place-content-center">
              <Show when={!pending()}>
                <button
                  class="btn btn-primary"
                  onClick={() => run(chooseProject())}
                >
                  Open folder…
                </button>
                <button class="btn btn-ghost" onClick={() => run(start())}>
                  Retry
                </button>
              </Show>
            </div>
          }
        >
          <Show when={state.route.startsWith("/config/")}>
            <div class="flex items-center gap-1 px-4 py-2 border-b border-border">
              <For each={["global", "project"] as const}>
                {(scope) => (
                  <button
                    class="btn h-7"
                    classList={{
                      "btn-secondary": state.route.endsWith(scope),
                      "btn-ghost": !state.route.endsWith(scope),
                    }}
                    onClick={() => run(navigate(`/config/${scope}`))}
                  >
                    {scope === "project" ? "Project" : "Global"}
                  </button>
                )}
              </For>
              <button
                class="btn btn-ghost ml-auto h-7"
                title="Edit global instructions.md"
                onClick={() =>
                  run(window.hooman.action({ type: "instructions" }))
                }
              >
                Edit instructions…
              </button>
            </div>
          </Show>
          <ChatApp commands={commands} />
        </Show>
      </main>
      <Show when={pending()}>
        <div
          role="status"
          class="fixed inset-0 z-40 flex items-center justify-center gap-2 bg-background/90 text-muted"
        >
          <LoaderCircle size={16} class="animate-spin text-accent" />
          {pending()}
        </div>
      </Show>
      <Show when={error()}>
        <div
          role="alert"
          class="fixed bottom-5 right-5 z-50 max-w-lg rounded-md border border-error/60 bg-panel px-3 py-2 text-xs shadow-xl flex items-center gap-3"
        >
          <span class="break-all">{error()}</span>
          <button class="icon" title="Dismiss" onClick={() => setError("")}>
            <X size={15} />
          </button>
        </div>
      </Show>
      <Dialogs />
    </div>
  );
}
