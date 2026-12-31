import { For, Show, lazy, onCleanup, onMount, type JSX } from "solid-js";
import { diffLines } from "diff";
import { LoaderCircle, X } from "lucide-solid";
import type { HostCommand } from "../../vscode/webview/components/Composer";
import ChatApp from "../../vscode/webview/App";
import {
  state,
  requestStickToBottom,
  changeSide,
  openLink,
  openSessionsPanel,
  sessionState,
  setConfigOption,
} from "../../vscode/webview/store";
import { flattenSelectOptions } from "../../vscode/webview/lib/config-options";
import {
  project,
  revealNotification,
  pending,
  error,
  setError,
  run,
  navigate,
  chooseProject,
  trustProject,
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
import Sidebar from "./Sidebar";
import Palette from "./Palette";
import Chat from "./Chat";
import { listenBrowser, shells, chatKey } from "./panes";
import {
  actions,
  modifier,
  palette,
  setInspector,
  setPalette,
  setSearching,
  shortcuts,
  setShortcuts,
} from "./workspace";

const TerminalDock = lazy(() => import("./TerminalDock"));

function Modal(props: {
  title: string;
  close: () => void;
  children: JSX.Element;
  wide?: boolean;
}) {
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  onCleanup(() => dialog.close());
  return (
    <dialog
      ref={dialog}
      aria-label={props.title}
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
  {
    name: "trust",
    description: "Trust project hooks, MCP servers and saved approvals",
    run: trustProject,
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
      <Show when={palette()}>
        <Palette />
      </Show>
      <Show when={shortcuts()}>
        <Modal title="Keyboard shortcuts" close={() => setShortcuts(false)}>
          <dl class="key-guide">
            <For
              each={actions().filter((a) => a.key && a.detail !== "Open tab")}
            >
              {(a) => (
                <>
                  <dt>{a.label}</dt>
                  <dd>
                    <kbd>
                      {modifier} {a.key}
                    </kbd>
                  </dd>
                </>
              )}
            </For>
            <dt>Next or previous tab</dt>
            <dd>
              <kbd>Ctrl (Shift) Tab</kbd>
            </dd>
            <dt>Switch tabs</dt>
            <dd>
              <kbd>{modifier} 1–9</kbd>
            </dd>
            <dt>Find in chat</dt>
            <dd>
              <kbd>{modifier} F</kbd>
            </dd>
            <dt>Browse commands</dt>
            <dd>
              <kbd>/</kbd>
            </dd>
            <dt>New line</dt>
            <dd>
              <kbd>Shift Enter</kbd>
            </dd>
          </dl>
        </Modal>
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
  onMount(() => {
    onCleanup(
      listenBrowser((key) => {
        if (key === chatKey()) setInspector(undefined);
      }),
    );
    onCleanup(
      window.hooman.onShowChat(({ projectId, sessionId, requestId }) => {
        if (!revealNotification(projectId, sessionId, requestId)) return;
        setPalette(false);
        setShortcuts(false);
        setSearching(false);
        setInspector(undefined);
        const side = sessionState().side;
        const open = side.permissions.some((p) => p.id === requestId);
        if (side.open !== open) changeSide({ open });
        if (!requestId) requestStickToBottom();
        requestAnimationFrame(() => {
          if (state.activeSessionId !== sessionId) return;
          const card =
            requestId &&
            document.querySelector<HTMLElement>(
              '[data-request-id="' + CSS.escape(requestId) + '"]',
            );
          if (card) {
            card.focus({ preventScroll: true });
            // Center only the transcript. Scrolling the outer document can hide the tab bar.
            const feed = card.closest<HTMLElement>(".chat-transcript");
            if (feed)
              feed.scrollTop +=
                card.getBoundingClientRect().top -
                feed.getBoundingClientRect().top -
                Math.max(0, (feed.clientHeight - card.offsetHeight) / 2);
          } else
            document
              .querySelector<HTMLTextAreaElement>(".compose textarea")
              ?.focus();
        });
      }),
    );
  });
  return (
    <div class="desktop flex h-full min-h-0">
      <Show when={state.route !== "/" && project()}>
        <Sidebar />
      </Show>
      <main
        class="min-w-0 flex-1 h-full flex flex-col"
        classList={{
          manage: state.route !== "/" && state.route !== "/chat",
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
            <div class="scope">
              <For each={["global", "project"] as const}>
                {(scope) => (
                  <button
                    class="btn h-7"
                    aria-pressed={state.route.endsWith(scope)}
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
          <Show when={state.route === "/chat"} fallback={<ChatApp />}>
            <Chat commands={commands} />
          </Show>
        </Show>
        <Show when={shells().length > 0}>
          <TerminalDock />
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
