import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
  type Component,
} from "solid-js";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleDot,
  Cpu,
  Edit3,
  FileText,
  Loader2,
  Play,
  RefreshCw,
} from "lucide-solid";
import { state } from "../store";
import { Markdown } from "../lib/markdown";
import { parsePlanText, type PlanTaskItem } from "../lib/plan-render";
import { post } from "../lib/vscode-api";

type IconComponent = Component<{ size?: number; class?: string }>;

export default function PlanEditorView() {
  const parsed = createMemo(() =>
    parsePlanText(state.planView?.text ?? "", state.planView?.name ?? "Plan"),
  );
  const body = createMemo(() => {
    const { rawRemainder, title } = parsed();
    const heading = /^#[ \t]+([^\r\n]+)(?:\r?\n|$)/.exec(rawRemainder);
    return heading?.[1].trim() === title
      ? rawRemainder.slice(heading[0].length).trim()
      : rawRemainder;
  });
  const count = (status: ReturnType<typeof normalizeStatus>) =>
    parsed().tasks.filter((task) => normalizeStatus(task.status) === status)
      .length;
  const completed = createMemo(() => count("completed"));
  const inProgress = createMemo(() => count("in_progress"));
  const [buildOpen, setBuildOpen] = createSignal(false);
  let menuButton: HTMLButtonElement | undefined;
  let menuRef: HTMLDivElement | undefined;

  // Close the build menu when clicking outside of it. A transparent full-screen
  // overlay would sit above the menu (it paints in the root stacking context)
  // and swallow the item clicks, so use a document listener that ignores
  // clicks inside the menu instead.
  createEffect(() => {
    if (!buildOpen()) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef && !menuRef.contains(event.target as Node)) {
        setBuildOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setBuildOpen(false);
        menuButton?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
    document.addEventListener("mousedown", onPointerDown);
    onCleanup(() => document.removeEventListener("mousedown", onPointerDown));
  });

  const buildDisabled = createMemo(
    () => state.planView?.busy || !state.planView?.text.trim(),
  );

  function triggerBuild() {
    if (buildDisabled()) return;
    setBuildOpen(false);
    post({ type: "build" });
  }

  function triggerEditMarkdown() {
    setBuildOpen(false);
    post({ type: "editMarkdown" });
  }

  function triggerRefresh() {
    setBuildOpen(false);
    post({ type: "refresh" });
  }

  return (
    <div class="flex h-full min-h-0 flex-col bg-[var(--vscode-editor-background)] text-foreground">
      {/* Header */}
      <header class="shrink-0 border-b border-border bg-[var(--vscode-sideBar-background)] px-3 py-3 sm:px-5">
        {/* Title + actions */}
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1 basis-72">
            <h1
              title={parsed().title}
              class="line-clamp-2 wrap-anywhere text-lg font-semibold leading-tight tracking-tight text-foreground"
            >
              {parsed().title}
            </h1>
            <Show when={state.planView?.dirty}>
              <div class="mt-1">
                <StatusPill
                  icon={Circle}
                  label="Unsaved changes"
                  variant="warning"
                />
              </div>
            </Show>
          </div>

          <div class="flex max-w-full flex-wrap items-center gap-1.5 ml-auto">
            {/* Model picker */}
            <Show
              when={
                state.planView?.modelLabel &&
                state.planView.modelLabel !== "Model"
              }
            >
              <button
                type="button"
                class="btn btn-ghost btn-control border border-border"
                onClick={() => post({ type: "pickModel" })}
                title="Choose model"
              >
                <Cpu size={12} class="text-accent" />
                <span class="max-w-[min(11em,30vw)] truncate">
                  {state.planView?.modelLabel}
                </span>
                <ChevronDown size={11} class="opacity-60" />
              </button>
            </Show>

            {/* Build + menu */}
            <div ref={menuRef} class="relative ml-auto flex items-center">
              <button
                type="button"
                disabled={buildDisabled()}
                class="btn btn-primary btn-control rounded-r-none"
                onClick={triggerBuild}
                title="Build this plan now"
              >
                <Show
                  when={state.planView?.busy}
                  fallback={<Play size={12} fill="currentColor" />}
                >
                  <Loader2 size={12} class="animate-spin-slow" />
                </Show>
                <span>Build</span>
              </button>
              <button
                type="button"
                ref={menuButton}
                class="btn btn-primary btn-control rounded-l-none border-l border-button-foreground/30 px-2"
                onClick={() => setBuildOpen((v) => !v)}
                title="More build actions"
                aria-label="More build actions"
                aria-expanded={buildOpen()}
              >
                <ChevronDown
                  size={11}
                  class={`opacity-80 transition-transform ${buildOpen() ? "rotate-180" : ""}`}
                />
              </button>

              <Show when={buildOpen()}>
                <div class="absolute right-0 top-full z-50 mt-1.5 max-h-[min(14rem,45vh)] min-w-[11em] overflow-y-auto rounded-md border border-border bg-panel py-1 shadow-lg scroll-thin">
                  <DropdownItem
                    icon={Play}
                    label="Build now"
                    disabled={buildDisabled()}
                    onClick={triggerBuild}
                  />
                  <DropdownItem
                    icon={Edit3}
                    label="Edit markdown"
                    onClick={triggerEditMarkdown}
                  />
                  <DropdownItem
                    icon={RefreshCw}
                    label="Refresh view"
                    onClick={triggerRefresh}
                  />
                </div>
              </Show>
            </div>
          </div>
        </div>
      </header>

      {/* Content */}
      <div class="scroll-thin min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        <div class="mx-auto flex max-w-6xl flex-col gap-4 lg:flex-row">
          <main class="mx-auto w-full min-w-0 max-w-3xl space-y-4 lg:flex-1 empty:hidden">
            {/* Empty plan */}
            <Show
              when={state.planView?.text.trim()}
              fallback={
                <div class="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-panel/30 px-4 py-8 sm:py-14 text-center">
                  <div class="mb-4 flex h-12 w-12 items-center justify-center rounded-md bg-panel">
                    <FileText size={22} class="text-muted" />
                  </div>
                  <h3 class="text-base font-medium text-foreground">
                    Plan is empty
                  </h3>
                  <p class="mt-1 max-w-xs text-sm text-muted">
                    Add goals and tasks in Markdown, then build to turn them
                    into action.
                  </p>
                  <button
                    type="button"
                    class="btn btn-primary btn-control mt-4"
                    onClick={() => post({ type: "editMarkdown" })}
                  >
                    <Edit3 size={14} />
                    Edit markdown
                  </button>
                </div>
              }
            >
              <Show when={parsed().overview || body()}>
                <article class="space-y-4 rounded-lg border border-border bg-panel/30 p-4 wrap-anywhere sm:p-6">
                  <Show when={parsed().overview}>
                    <p class="border-l-2 border-primary pl-3 text-sm leading-6">
                      {parsed().overview}
                    </p>
                  </Show>
                  <Show when={body()}>
                    <Markdown class="text-sm leading-6 text-[var(--vscode-editor-foreground)]">
                      {body()}
                    </Markdown>
                  </Show>
                </article>
              </Show>
            </Show>
          </main>

          {/* Task checklist sidebar */}
          <Show when={parsed().tasks.length > 0}>
            <aside
              class={
                "mx-auto w-full max-w-3xl shrink-0 " +
                (body() || parsed().overview ? "lg:w-80" : "")
              }
            >
              <div class="lg:sticky lg:top-0 rounded-lg border border-border bg-panel/35 p-4">
                <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <CheckCircle2 size={15} class="text-accent" />
                    Plan checklist
                  </div>
                  <span class="text-xs text-muted tabular-nums">
                    {completed()} / {parsed().tasks.length} done
                  </span>
                </div>

                {/* Progress bar */}
                <progress
                  class="plan-progress mb-3 block h-1.5 w-full overflow-hidden rounded-full"
                  aria-label="Tasks completed"
                  max={parsed().tasks.length}
                  value={completed()}
                />
                <Show when={inProgress()}>
                  <p class="mb-2 text-xs text-secondary">
                    {inProgress()} in progress
                  </p>
                </Show>
                <div class="divide-y divide-border">
                  <For each={parsed().tasks}>
                    {(task) => <TaskRow task={task} />}
                  </For>
                </div>
              </div>
            </aside>
          </Show>
        </div>
      </div>
    </div>
  );
}

function DropdownItem(props: {
  icon: IconComponent;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-foreground disabled:opacity-50 enabled:hover:bg-list-hover-bg enabled:hover:text-list-hover-fg"
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon size={13} class="text-muted" />
      <span class="min-w-0 flex-1 truncate">{props.label}</span>
    </button>
  );
}

function StatusPill(props: {
  icon: IconComponent;
  label: string;
  variant: "neutral" | "active" | "warning" | "success" | "error";
  spinning?: boolean;
}) {
  const Icon = props.icon;
  const variantClasses = {
    neutral: "border-border bg-panel/70 text-muted",
    active: "border-primary/30 bg-primary/10 text-primary",
    warning: "border-warning/30 bg-warning-bg text-warning",
    success: "border-success/30 bg-success/10 text-success",
    error: "border-error/30 bg-error/10 text-error",
  };

  return (
    <span
      class={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${variantClasses[props.variant]}`}
    >
      <Icon size={12} class={props.spinning ? "animate-spin-slow" : ""} />
      {props.label}
    </span>
  );
}

function TaskRow(props: { task: PlanTaskItem }) {
  const status = () => normalizeStatus(props.task.status);
  return (
    <div class="flex items-start gap-2.5 py-2.5 last:pb-0 wrap-anywhere">
      <div class="mt-0.5 shrink-0">
        <Switch>
          <Match when={status() === "completed"}>
            <CheckCircle2 size={16} class="text-success" />
          </Match>
          <Match when={status() === "in_progress"}>
            <CircleDot size={16} class="text-accent" />
          </Match>
          <Match when={status() === "blocked" || status() === "error"}>
            <AlertCircle size={16} class="text-warning" />
          </Match>
          <Match when={status() === "pending"}>
            <Circle size={16} class="text-muted" />
          </Match>
        </Switch>
      </div>
      <div class="min-w-0 flex-1">
        <div
          class={`text-sm leading-5 ${
            status() === "completed"
              ? "text-muted line-through"
              : "text-foreground"
          }`}
        >
          {props.task.description}
        </div>
        <Show when={props.task.status}>
          <div class="mt-0.5 text-[11px] text-muted first-letter:uppercase">
            {props.task.status!.replace(/[-_]/g, " ")}
          </div>
        </Show>
      </div>
    </div>
  );
}

function normalizeStatus(
  status: string | undefined,
): "pending" | "in_progress" | "completed" | "blocked" | "error" {
  if (!status) return "pending";
  const s = status.toLowerCase().replace(/[-\s_]/g, "");
  if (
    s === "done" ||
    s === "complete" ||
    s === "completed" ||
    s === "finished"
  ) {
    return "completed";
  }
  if (
    s === "inprogress" ||
    s === "progress" ||
    s === "active" ||
    s === "started" ||
    s === "doing"
  ) {
    return "in_progress";
  }
  if (s === "blocked" || s === "stuck" || s === "failed" || s === "error") {
    return s === "failed" || s === "error" ? "error" : "blocked";
  }
  return "pending";
}
