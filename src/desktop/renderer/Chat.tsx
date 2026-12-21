import {
  on,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  onCleanup,
  onMount,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import {
  ArrowDown,
  BookOpen,
  Bug,
  CodeXml,
  FileDiff,
  GitFork,
  ListChecks,
  ListTree,
  PanelRight,
  Plus,
  Search,
  Terminal,
  X,
} from "lucide-solid";
import TabStrip from "../../vscode/webview/components/TabStrip";
import Transcript from "../../vscode/webview/components/Transcript";
import PlanPanel from "../../vscode/webview/components/PlanPanel";
import EditsPanel from "../../vscode/webview/components/EditsPanel";
import QueuePanel from "../../vscode/webview/components/QueuePanel";
import SessionsPanel from "../../vscode/webview/components/SessionsPanel";
import LoadingOverlay from "../../vscode/webview/components/LoadingOverlay";
import DownloadStrip from "../../vscode/webview/components/DownloadStrip";
import StatusStrip from "../../vscode/webview/components/StatusStrip";
import UsageFooter from "../../vscode/webview/components/UsageFooter";
import BackgroundJobsBar from "../../vscode/webview/components/BackgroundJobsBar";
import Composer, {
  type HostCommand,
} from "../../vscode/webview/components/Composer";
import SessionLoadError from "../../vscode/webview/components/SessionLoadError";
import ToolCard from "../../vscode/webview/components/ToolCard";
import HoomanLogo from "../../vscode/webview/components/HoomanLogo";
import {
  activeTab,
  isActiveSessionLoading,
  prefillComposer,
  sessionState,
  state,
} from "../../vscode/webview/store";
import { flattenSelectOptions } from "../../vscode/webview/lib/config-options";
import { newChat, project } from "./controller";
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
import Find from "./Find";

const starters = [
  [
    BookOpen,
    "Explore project",
    "Walk me through the structure of this project and explain where to start.",
  ],
  [
    CodeXml,
    "Review changes",
    "Review my uncommitted changes for bugs and missing tests. Summarize the findings.",
  ],
  [Bug, "Fix a bug", "Help me investigate and fix this issue: "],
  [ListChecks, "Plan a feature", "Help me plan the implementation of "],
] as const;

function Welcome() {
  return (
    <div class="welcome">
      <HoomanLogo class="mark" />
      <h1>What are we working on?</h1>
    </div>
  );
}

function Starters() {
  return (
    <div class="starters" role="group" aria-label="Prompt suggestions">
      <For each={starters}>
        {([icon, label, prompt]) => (
          <button
            title={prompt}
            onClick={() => {
              prefillComposer(prompt);
              focusChat();
            }}
          >
            <Dynamic component={icon} size={15} />
            {label}
          </button>
        )}
      </For>
    </div>
  );
}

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
            when={sessionState().shellJobs.length}
            fallback={
              <div class="inactive">
                <Terminal />
                No running jobs
              </div>
            }
          >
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

function Conversation(props: { commands: HostCommand[] }) {
  let feed!: HTMLDivElement;
  const [scrolled, setScrolled] = createSignal(false);

  const empty = () =>
    !sessionState().items.length &&
    !isActiveSessionLoading() &&
    !sessionState().busy;
  function find(e: KeyboardEvent) {
    if (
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
    setScrolled(false);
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
  function transcript() {
    return feed.querySelector<HTMLElement>(":scope > .scroll-thin");
  }
  function onScroll(e: Event) {
    const el = transcript();
    if (el && e.target === el)
      setScrolled(el.scrollHeight - el.scrollTop - el.clientHeight > 120);
  }
  onMount(() => feed.addEventListener("scroll", onScroll, true));
  onCleanup(() => feed.removeEventListener("scroll", onScroll, true));
  return (
    <div class="conversation" classList={{ home: empty() }}>
      <div class="feed" role="region" aria-label="Conversation" ref={feed}>
        <Show when={!empty()} fallback={<Welcome />}>
          <Show when={searching()}>
            <Find
              root={transcript}
              close={() => {
                setSearching(false);
                focusChat();
              }}
            />
          </Show>
          <Transcript />

          <Show when={scrolled()}>
            <button
              class="latest"
              title="Jump to latest message"
              onClick={() => {
                const el = transcript();
                el?.scrollTo({
                  top: el.scrollHeight,
                  behavior: matchMedia("(prefers-reduced-motion: reduce)")
                    .matches
                    ? "instant"
                    : "smooth",
                });
              }}
            >
              <ArrowDown size={16} />
            </button>
          </Show>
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
        <StatusStrip />
        <UsageFooter />
        <Show when={inspector() !== "tasks"}>
          <BackgroundJobsBar />
        </Show>
      </div>
      <div class="compose">
        <Composer commands={props.commands} />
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
  );
}

export default function Chat(props: { commands: HostCommand[] }) {
  let area!: HTMLDivElement;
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
          <Show when={sessionState().items.length > 0}>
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
            disabled={!canFork()}
            onClick={fork}
          >
            <GitFork size={16} />
          </button>
          <button
            class="icon relative"
            title={`Chat activity (${modifier}+I)`}
            aria-expanded={!!inspector()}
            onClick={() => setInspector(inspector() ? undefined : "status")}
          >
            <PanelRight size={17} />
            <Show when={sessionState().shellJobs.length}>
              <span class="activity-dot absolute top-0 right-0" />
            </Show>
          </button>
        </div>
      </div>
      <div class="flex min-h-0 flex-1" ref={area} inert={state.sessionsOpen}>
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
      </div>
      <SessionsPanel />
    </div>
  );
}
