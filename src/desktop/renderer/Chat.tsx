import SideChat from "../../vscode/webview/components/SideChat";
import {
  on,
  createEffect,
  createMemo,
  For,
  Show,
  onCleanup,
  onMount,
} from "solid-js";
import {
  FileDiff,
  Globe,
  SquareTerminal,
  GitFork,
  ListTree,
  LockKeyhole,
  PanelRight,
  Plus,
  Search,
  Terminal,
  X,
} from "lucide-solid";
import PromptOutline from "../../vscode/webview/components/PromptOutline";
import TabStrip from "../../vscode/webview/components/TabStrip";
import SubagentTranscript from "../../vscode/webview/components/SubagentTranscript";
import Transcript from "../../vscode/webview/components/Transcript";
import PlanPanel from "../../vscode/webview/components/PlanPanel";
import EditsPanel from "../../vscode/webview/components/EditsPanel";
import QueuePanel from "../../vscode/webview/components/QueuePanel";
import SessionsPanel from "../../vscode/webview/components/SessionsPanel";
import LoadingOverlay from "../../vscode/webview/components/LoadingOverlay";
import DownloadStrip from "../../vscode/webview/components/DownloadStrip";
import StatusStrip from "../../vscode/webview/components/StatusStrip";
import UsageFooter from "../../vscode/webview/components/UsageFooter";
import SubagentsBar, {
  activeSubagents,
} from "../../vscode/webview/components/Subagents";
import BackgroundJobsBar from "../../vscode/webview/components/BackgroundJobsBar";
import Composer, {
  type HostCommand,
} from "../../vscode/webview/components/Composer";
import SessionLoadError from "../../vscode/webview/components/SessionLoadError";
import ToolCard from "../../vscode/webview/components/ToolCard";
import { Welcome, Starters } from "../../vscode/webview/components/EmptyState";
import {
  activeTab,
  selectedSubagent,
  isActiveSessionLoading,
  sessionState,
  state,
} from "../../vscode/webview/store";
import { flattenSelectOptions } from "../../vscode/webview/lib/config-options";
import type { SecretRequest } from "./global";
import {
  activeSecretRequest,
  newChat,
  project,
  run,
  attachFolders,
  droppedFileUri,
} from "./controller";
import {
  canFork,
  fork,
  focusChat,
  inspector,
  narrow,
  setNarrow,
  searching,
  setSearching,
  modifier,
  setInspector,
} from "./workspace";
import Browser from "./Browser";
import {
  activeShell,
  browserOpen,
  terminalOpen,
  toggleBrowser,
  toggleTerminal,
} from "./panes";

const views = {
  status: "Session details",
  tools: "Tool activity",
  tasks: "Background jobs",
  changes: "File changes",
};
function Inspector() {
  onMount(() =>
    document
      .querySelector<HTMLButtonElement>('.inspector [aria-pressed="true"]')
      ?.focus(),
  );
  const tools = createMemo(() =>
    sessionState()
      .items.filter((i) => i.kind === "tool")
      .reverse(),
  );
  return (
    <section class="inspector" aria-label="Chat activity">
      <div class="flex items-center gap-1 border-b border-border p-2">
        <For each={["status", "changes", "tools", "tasks"] as const}>
          {(key) => (
            <button
              class="btn flex-1"
              classList={{
                "btn-secondary": inspector() === key,
                "btn-ghost": inspector() !== key,
              }}
              aria-pressed={inspector() === key}
              onClick={() => setInspector(key)}
            >
              {key === "status"
                ? "Details"
                : key === "tools"
                  ? "Tools"
                  : key === "changes"
                    ? "Changes"
                    : "Jobs"}
            </button>
          )}
        </For>
        <button
          title="Close activity"
          class="icon"
          onClick={() => {
            setInspector(undefined);
            focusChat();
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div class="scroll-thin overflow-y-auto p-4">
        <h2 class="font-semibold text-sm mb-4">{views[inspector()!]}</h2>
        <Show when={inspector() === "changes"}>
          <Show
            when={sessionState().edits.length}
            fallback={
              <div class="inactive">
                <FileDiff />
                No pending changes
              </div>
            }
          >
            <EditsPanel />
          </Show>
        </Show>
        <Show when={inspector() === "tasks"}>
          <Show
            when={sessionState().shellJobs.length || activeSubagents().length}
            fallback={
              <div class="inactive">
                <Terminal />
                No running jobs
              </div>
            }
          >
            <SubagentsBar />
            <BackgroundJobsBar />
          </Show>
        </Show>
        <Show when={inspector() === "tools"}>
          <div class="flex flex-col gap-2">
            <For
              each={tools()}
              fallback={
                <div class="inactive">
                  <ListTree />
                  No tool calls yet
                </div>
              }
            >
              {(item) => <ToolCard item={item} />}
            </For>
          </div>
        </Show>
        <Show when={inspector() === "status"}>
          <dl>
            <dt>Project</dt>
            <dd>{project()?.cwd}</dd>
            <For each={sessionState().configOptions}>
              {(o) => (
                <>
                  <dt>{o.name}</dt>
                  <dd>
                    {o.type === "select"
                      ? (flattenSelectOptions(o.options).find(
                          (i) => i.value === o.currentValue,
                        )?.name ?? o.currentValue)
                      : o.currentValue
                        ? "On"
                        : "Off"}
                  </dd>
                </>
              )}
            </For>
            <dt>Tool calls</dt>
            <dd>{tools().length}</dd>
            <dt>Pending edits</dt>
            <dd>{sessionState().edits.length}</dd>
            <dt>Session ID</dt>
            <dd class="font-mono text-xs">{state.activeSessionId}</dd>
          </dl>
          <UsageFooter />
        </Show>
      </div>
    </section>
  );
}

function SecretPrompt(props: { request: SecretRequest }) {
  let input!: HTMLInputElement;
  let sent = false;
  onMount(() => input.focus({ preventScroll: true }));
  onCleanup(() => {
    input.value = "";
  });
  function finish(answer?: string) {
    if (sent) return;
    sent = true;
    input.value = "";
    window.hooman.respondToSecret(props.request.requestId, answer);
  }
  return (
    <form
      class="composer-box flex flex-col rounded-lg border border-border bg-input"
      aria-label="Secret input"
      onSubmit={(e) => {
        e.preventDefault();
        if (input.value) finish(input.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish();
        }
      }}
    >
      <div class="flex items-center gap-2 text-sm font-semibold">
        <LockKeyhole size={15} class="text-accent" />
        Secret input
      </div>
      <label
        for="requested-secret"
        class="scroll-thin max-h-[12vh] overflow-auto text-[13px] break-words"
      >
        {props.request.question}
      </label>
      <input
        id="requested-secret"
        type="password"
        autocomplete="new-password"
        ref={input}
        data-request-id={props.request.requestId}
        class="field-control w-full shrink-0"
        required
        aria-describedby="secret-help"
      />
      <div class="flex flex-wrap items-center gap-2">
        <span id="secret-help" class="min-w-40 flex-1 text-xs text-muted">
          Only the vault reference is shared with the model.
        </span>
        <button
          class="btn btn-secondary"
          type="button"
          onClick={() => finish()}
        >
          Cancel
        </button>
        <button class="btn btn-primary" type="submit">
          Save to vault
        </button>
      </div>
    </form>
  );
}

function Conversation(props: { commands: HostCommand[] }) {
  let feed!: HTMLDivElement;

  const empty = () =>
    !sessionState().items.length &&
    !isActiveSessionLoading() &&
    !sessionState().busy;
  function find(e: KeyboardEvent) {
    if (
      sessionState().side.open ||
      e.key.toLowerCase() !== "f" ||
      !(e.ctrlKey || e.metaKey) ||
      state.sessionsOpen ||
      document.querySelector("dialog[open]") ||
      empty()
    )
      return;
    e.preventDefault();
    if (narrow()) setInspector(undefined);
    setSearching(true);
    feed.querySelector<HTMLInputElement>("input[type=search]")?.select();
  }
  onMount(() => window.addEventListener("keydown", find));
  onCleanup(() => window.removeEventListener("keydown", find));
  createEffect(() => {
    void state.activeSessionId;
    setSearching(false);
  });
  createEffect(() => {
    if (isActiveSessionLoading() || state.sessionsOpen) return;
    void state.activeSessionId;
    queueMicrotask(() => {
      if (
        document.activeElement === document.body ||
        (empty() && !inspector() && !document.querySelector("dialog[open]"))
      )
        document
          .querySelector<HTMLTextAreaElement>(".compose textarea")
          ?.focus();
    });
  });
  return (
    <div class="conversation" classList={{ home: empty() }}>
      <div
        class="contents"
        classList={{
          invisible: !!selectedSubagent() || sessionState().side.open,
        }}
        inert={!!selectedSubagent() || sessionState().side.open}
      >
        <div class="feed" role="region" aria-label="Conversation" ref={feed}>
          <Show when={!empty()} fallback={<Welcome />}>
            <Transcript
              searching={searching()}
              closeSearch={() => {
                setSearching(false);
                focusChat();
              }}
            />
          </Show>
        </div>
        <span class="sr-only" role="status">
          {sessionState().busy
            ? "Hooman is working"
            : sessionState().items.length
              ? "Response ready"
              : ""}
        </span>
        <div class="scroll-thin turn-status">
          <PlanPanel />
          <Show when={inspector() !== "changes"}>
            <EditsPanel />
          </Show>
          <QueuePanel />
          <DownloadStrip />
          <Show when={!activeSecretRequest()}>
            <StatusStrip />
          </Show>
          <UsageFooter />
          <Show when={inspector() !== "tasks"}>
            <SubagentsBar />
            <BackgroundJobsBar />
          </Show>
        </div>
        <div class="compose">
          <Show
            when={activeSecretRequest()}
            keyed
            fallback={
              <Composer
                commands={props.commands}
                attachFolders={() => run(attachFolders())}
                droppedFileUri={droppedFileUri}
              />
            }
          >
            {(request) => <SecretPrompt request={request} />}
          </Show>
        </div>
        <Show when={empty()}>
          <div class="suggestions">
            <Show
              when={!sessionState().composerText}
              fallback={
                <span class="text-xs text-muted">
                  Enter to send · Shift+Enter for a new line
                </span>
              }
            >
              <Starters />
            </Show>
          </div>
        </Show>
        <LoadingOverlay />
      </div>
      <Show when={sessionState().side.open && !selectedSubagent()}>
        <SideChat />
      </Show>
      <Show when={selectedSubagent()?.id} keyed>
        {(_id) => <SubagentTranscript run={selectedSubagent()!} />}
      </Show>
    </div>
  );
}

export default function Chat(props: { commands: HostCommand[] }) {
  let area!: HTMLDivElement;
  createEffect(
    on(
      () => selectedSubagent()?.id || sessionState().side.open,
      (id) => {
        if (id && narrow()) setInspector(undefined);
        setSearching(false);
      },
    ),
  );
  createEffect(
    on(
      () => state.activeSessionId,
      () => {
        if (narrow()) setInspector(undefined);
      },
      { defer: true },
    ),
  );

  onMount(() => {
    const observer = new ResizeObserver(([entry]) =>
      setNarrow(entry.contentRect.width < 840),
    );
    observer.observe(area);
    onCleanup(() => observer.disconnect());
  });
  return (
    <div class="chat-workspace">
      <div class="chat-header" inert={state.sessionsOpen}>
        <TabStrip />
        <button class="icon" title="Open new tab" onClick={newChat}>
          <Plus size={17} />
        </button>
        <div class="ml-auto flex items-center gap-1">
          <Show
            when={
              !selectedSubagent() &&
              !sessionState().side.open &&
              (!narrow() || !inspector())
            }
          >
            <PromptOutline />
          </Show>
          <Show
            when={
              !selectedSubagent() &&
              !sessionState().side.open &&
              sessionState().items.length > 0
            }
          >
            <button
              class="icon"
              title={`Find in chat (${modifier}+F)`}
              aria-expanded={searching()}
              onClick={() => {
                if (narrow()) setInspector(undefined);
                setSearching(!searching());
              }}
            >
              <Search size={16} />
            </button>
          </Show>
          <button
            class="icon"
            title="Fork active chat"
            disabled={
              !!selectedSubagent() || sessionState().side.open || !canFork()
            }
            onClick={fork}
          >
            <GitFork size={16} />
          </button>
          <button
            class="icon"
            title="Toggle browser"
            aria-expanded={browserOpen() && !inspector()}
            onClick={() => {
              if (!inspector() || !browserOpen()) toggleBrowser();
              setInspector(undefined);
            }}
          >
            <Globe size={16} />
          </button>
          <button
            class="icon"
            title={`Toggle terminal (${modifier}+\`)`}
            aria-expanded={terminalOpen() && !!activeShell()}
            onClick={toggleTerminal}
          >
            <SquareTerminal size={17} />
          </button>
          <button
            class="icon relative"
            title={`Chat activity (${modifier}+I)`}
            aria-expanded={!!inspector()}
            onClick={() => setInspector(inspector() ? undefined : "status")}
          >
            <PanelRight size={17} />
            <Show
              when={sessionState().shellJobs.length || activeSubagents().length}
            >
              <span class="activity-dot absolute top-0 right-0" />
            </Show>
          </button>
        </div>
      </div>
      <div
        class="chat-area relative flex min-h-0 flex-1"
        ref={area}
        inert={state.sessionsOpen}
      >
        <div
          class="flex min-w-0 flex-1"
          classList={{ hidden: narrow() && !!inspector() }}
        >
          <Show
            when={activeTab()?.loadError}
            fallback={<Conversation commands={props.commands} />}
          >
            {(error) => <SessionLoadError message={error()} />}
          </Show>
        </div>
        <Show when={inspector()}>
          <Inspector />
        </Show>
        <Show
          when={!inspector() && browserOpen() && state.activeSessionId}
          keyed
        >
          {(id) => <Browser sessionId={id} />}
        </Show>
      </div>
      <SessionsPanel />
    </div>
  );
}
