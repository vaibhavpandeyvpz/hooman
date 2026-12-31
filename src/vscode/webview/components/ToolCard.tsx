import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleSlash,
  FileText,
  LoaderCircle,
  Wrench,
  Terminal,
  Search,
  FilePenLine,
  X,
} from "lucide-solid";
import type { ToolCallStatusUi, TranscriptItem } from "../store";
import { toolDetailText, toolInputText, truncate } from "../lib/tool-format";
import { openLink } from "../store";
import { SubagentCard } from "./Subagents";
import CopyButton from "./CopyButton";
import DiffCard from "./DiffCard";

const MAX_INLINE_LOCATIONS = 3;

const STATUS_CLASS: Record<ToolCallStatusUi, string> = {
  pending: "text-muted",
  in_progress: "text-accent",
  completed: "text-success",
  failed: "text-error",
  cancelled: "text-muted",
};

function StatusIcon(props: { status: ToolCallStatusUi }) {
  return (
    <Switch fallback={<Circle size={13} />}>
      <Match when={props.status === "in_progress"}>
        <LoaderCircle size={13} class="animate-spin-slow" />
      </Match>
      <Match when={props.status === "completed"}>
        <Check size={13} />
      </Match>
      <Match when={props.status === "failed"}>
        <X size={13} />
      </Match>
      <Match when={props.status === "cancelled"}>
        <CircleSlash size={13} />
      </Match>
    </Switch>
  );
}

function ToolLocationLink(props: {
  location: { path: string; line?: number | null };
}) {
  return (
    <button
      type="button"
      class="flex min-w-0 items-center gap-1 text-accent hover:underline"
      title={props.location.path}
      onClick={() =>
        openLink(
          encodeURIComponent(props.location.path) +
            (props.location.line ? `#L${props.location.line}` : ""),
        )
      }
    >
      <FileText size={11} class="shrink-0" />
      <span class="truncate">
        {props.location.path.split(/[\\/]/).filter(Boolean).at(-1) ??
          props.location.path}
      </span>
    </button>
  );
}

function preview(input: unknown) {
  if (!input || typeof input !== "object") return "";
  const args = input as Record<string, unknown>;
  for (const key of [
    "command",
    "path",
    "file_path",
    "pattern",
    "query",
    "description",
  ]) {
    const value = args[key];
    if (typeof value === "string" && value.trim())
      return truncate(value.trim().split("\n", 1)[0] ?? "", 150);
  }
  return "";
}

function ToolText(props: { label: string; text: string; live?: boolean }) {
  const [full, setFull] = createSignal(false);
  let output!: HTMLPreElement;
  createEffect(() => {
    if (!props.live) return;
    void props.text;
    output.scrollTop = output.scrollHeight;
  });
  return (
    <div class="mt-1 rounded-md bg-code-bg">
      <div class="flex items-center gap-2 pl-2 pr-1 text-[11.5px] text-muted">
        <span class="mr-auto">{props.label}</span>
        <Show when={props.text.length > 4000 && !props.live}>
          <button
            class="hover:text-foreground"
            aria-expanded={full()}
            onClick={() => setFull(!full())}
          >
            {full() ? "Show less" : "Show all"}
          </button>
        </Show>
        <CopyButton
          label={"Copy " + props.label.toLowerCase()}
          text={props.text}
        />
      </div>
      <pre
        ref={output}
        class="scroll-thin max-h-48 overflow-auto whitespace-pre-wrap break-all px-2 pb-2 font-mono text-[11.5px]"
      >
        {props.live || full() ? props.text : truncate(props.text, 4000)}
      </pre>
    </div>
  );
}

export default function ToolCard(props: {
  item: Extract<TranscriptItem, { kind: "tool" }>;
}) {
  if (props.item.subagent) return <SubagentCard run={props.item.subagent} />;
  const [seconds, setSeconds] = createSignal(0);
  const running = createMemo(() => props.item.status === "in_progress");
  createEffect(() => {
    if (!running()) return;
    const start = Date.now();
    setSeconds(0);
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    onCleanup(() => clearInterval(timer));
  });
  const [outputOpen, setOutputOpen] = createSignal<boolean>();
  const [locationsOpen, setLocationsOpen] = createSignal(false);
  const extraLocations = createMemo(
    () => props.item.locations?.slice(MAX_INLINE_LOCATIONS) ?? [],
  );
  const diffs = createMemo(() =>
    props.item.content.filter((c) => c.type === "diff"),
  );
  const input = createMemo(() =>
    diffs().length ? "" : toolInputText(props.item.rawInput),
  );
  const detail = createMemo(() => toolDetailText(props.item.content));
  const hint = createMemo(() => preview(props.item.rawInput));
  const expandable = () => Boolean(input() || detail());
  const expanded = () => outputOpen() ?? props.item.live;
  createEffect(() => {
    if (props.item.status === "failed") setOutputOpen(true);
  });

  return (
    <div
      class={`tool-card @container self-stretch rounded-lg border px-2 py-1 text-[12.5px] ${
        props.item.status === "failed" ? "border-error/40" : "border-border"
      }`}
    >
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <button
          class="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left enabled:hover:bg-list-hover-bg disabled:cursor-default"
          disabled={!expandable()}
          aria-expanded={expandable() ? expanded() : undefined}
          title={hint() || props.item.title}
          onClick={() => setOutputOpen(!expanded())}
        >
          <span
            class={STATUS_CLASS[props.item.status]}
            role="img"
            aria-label={props.item.status.replace("_", " ")}
          >
            <StatusIcon status={props.item.status} />
          </span>
          <span class="text-muted">
            <Switch fallback={<Wrench size={14} />}>
              <Match
                when={
                  props.item.toolKind === "execute" ||
                  props.item.title === "shell"
                }
              >
                <Terminal size={14} />
              </Match>
              <Match when={props.item.toolKind === "read"}>
                <FileText size={14} />
              </Match>
              <Match when={props.item.toolKind === "edit"}>
                <FilePenLine size={14} />
              </Match>
              <Match when={props.item.toolKind === "search"}>
                <Search size={14} />
              </Match>
            </Switch>
          </span>
          <span class="truncate font-medium">{props.item.title}</span>
          <Show when={hint() && hint() !== props.item.title}>
            <span class="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted">
              {hint()}
            </span>
          </Show>
          <span class="ml-auto flex shrink-0 items-center gap-1 text-muted">
            <Show when={running()}>
              <span class="tabular-nums">{seconds()}s</span>
            </Show>
            <Show when={expandable()}>
              {expanded() ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )}
            </Show>
          </span>
        </button>
        <Show when={props.item.locations?.length}>
          <div class="flex min-w-0 max-w-1/2 items-center gap-2 @max-[300px]:max-w-full @max-[300px]:basis-full">
            <div class="flex min-w-0 items-center gap-1.5">
              <For each={props.item.locations?.slice(0, MAX_INLINE_LOCATIONS)}>
                {(loc) => <ToolLocationLink location={loc} />}
              </For>
            </div>
            <Show when={extraLocations().length > 0}>
              <button
                type="button"
                class="shrink-0 whitespace-nowrap text-[11.5px] text-muted hover:text-foreground"
                aria-expanded={locationsOpen()}
                onClick={() => setLocationsOpen((v) => !v)}
              >
                {locationsOpen()
                  ? "Show fewer"
                  : `+${extraLocations().length} more`}
              </button>
            </Show>
          </div>
        </Show>
      </div>
      <Show when={locationsOpen() && extraLocations().length > 0}>
        <div class="mt-1 flex max-h-24 flex-wrap gap-x-2 gap-y-1 overflow-y-auto scroll-thin">
          <For each={extraLocations()}>
            {(loc) => <ToolLocationLink location={loc} />}
          </For>
        </div>
      </Show>
      <Show when={expanded() && input()}>
        <ToolText label="Input" text={input()} />
      </Show>
      <Show when={diffs().length > 0}>
        <div class="flex flex-col gap-1.5">
          <For each={diffs()}>
            {(d) =>
              d.type === "diff" ? (
                <DiffCard
                  path={d.path}
                  oldText={d.oldText ?? null}
                  newText={d.newText}
                />
              ) : null
            }
          </For>
        </div>
      </Show>
      <Show when={expanded() && detail()}>
        <ToolText label="Output" text={detail()} live={props.item.live} />
      </Show>
    </div>
  );
}
