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
  X,
} from "lucide-solid";
import type { ToolCallStatusUi, TranscriptItem } from "../store";
import { toolDetailText, toolInputText, truncate } from "../lib/tool-format";
import { openLink } from "../store";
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

export default function ToolCard(props: {
  item: Extract<TranscriptItem, { kind: "tool" }>;
}) {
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
  const [outputOpen, setOutputOpen] = createSignal(false);
  const [locationsOpen, setLocationsOpen] = createSignal(false);
  const extraLocations = createMemo(
    () => props.item.locations?.slice(MAX_INLINE_LOCATIONS) ?? [],
  );
  const diffs = createMemo(() =>
    props.item.content.filter((c) => c.type === "diff"),
  );
  const hasInput = createMemo(
    () => diffs().length === 0 && toolInputText(props.item.rawInput).length > 0,
  );
  const detail = createMemo(() => toolDetailText(props.item.content));

  // Keep the output expanded while streaming live terminal output or when
  // the tool failed; otherwise leave collapse state to the user.
  const forceOpen = createMemo(
    () => props.item.live || props.item.status === "failed",
  );

  let detailRef: HTMLDivElement | undefined;
  createEffect(() => {
    // Track dependencies before the guard so live-output growth keeps re-running this.
    const text = detail();
    if (props.item.live && detailRef) {
      void text;
      detailRef.scrollTop = detailRef.scrollHeight;
    }
  });

  return (
    <div
      class={`@container self-stretch rounded-md border px-2.5 py-1.5 text-[12.5px] ${
        props.item.status === "failed" ? "border-error/40" : "border-border"
      }`}
    >
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span class={STATUS_CLASS[props.item.status]}>
          <StatusIcon status={props.item.status} />
        </span>
        <Wrench size={13} class="shrink-0 text-muted" />
        <span class="min-w-0 flex-1 truncate">{props.item.title}</span>
        <Show when={running()}>
          <span class="shrink-0 text-muted tabular-nums">
            Running · {seconds()}s
          </span>
        </Show>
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
      <Show
        when={hasInput() && (props.item.status !== "completed" || outputOpen())}
      >
        <div class="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-all rounded bg-code-bg px-2 py-1 font-mono text-[11.5px] scroll-thin">
          {truncate(toolInputText(props.item.rawInput), 600)}
        </div>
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
      <Show
        when={
          detail().length > 0 ||
          (hasInput() && props.item.status === "completed")
        }
      >
        <div class="mt-1">
          <button
            type="button"
            class="flex items-center gap-1 text-[11.5px] text-muted hover:text-foreground"
            aria-expanded={Boolean(outputOpen() || forceOpen())}
            disabled={Boolean(forceOpen())}
            onClick={() => setOutputOpen((v) => !v)}
          >
            {outputOpen() || forceOpen() ? (
              <ChevronDown size={12} />
            ) : (
              <ChevronRight size={12} />
            )}
            {props.item.status === "completed" && hasInput()
              ? "Details"
              : "Output"}
          </button>
          <Show when={detail().length > 0 && (outputOpen() || forceOpen())}>
            <div
              ref={detailRef}
              class="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11.5px] text-muted scroll-thin"
            >
              {truncate(detail(), 4000)}
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
}
