import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
} from "solid-js";
import { Target } from "lucide-solid";
import { formatClock } from "../lib/format";
import { activeTab, sessionState } from "../store";

export default function StatusStrip() {
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    if (!sessionState().busy) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });
  const activityLabel = createMemo(() => {
    const session = sessionState();
    if (session.stopping) return "Stopping…";
    if (activeTab()?.pendingPermissions) {
      return session.items.some(
        (item) =>
          item.kind === "permission" && item.question && !item.resolvedNote,
      )
        ? "Waiting for your answer"
        : "Waiting for approval";
    }
    if (session.goal?.phase === "evaluating") return "Evaluating goal…";
    switch (session.activity.type) {
      case "thinking":
        return "Thinking…";
      case "streaming":
        return "Writing reply…";
      case "tool":
        return "Running " + session.activity.title + "…";
      default:
        return "Working…";
    }
  });
  return (
    <Show when={sessionState().busy}>
      <Show when={sessionState().goal}>
        {(goal) => (
          <div
            class="mx-2.5 mb-1.5 rounded-md border border-accent/25 bg-accent/5 px-2.5 py-2"
            role="status"
          >
            <div class="flex items-center gap-1.5 text-[12px]">
              <Target size={14} class="text-accent" />
              <span class="font-semibold">
                {goal().phase === "replaced"
                  ? "Goal updated"
                  : goal().phase === "refining"
                    ? "Refining goal"
                    : "Goal"}
              </span>
              <span class="ml-auto tabular-nums text-muted">
                Attempt {goal().attempt}/{goal().maxAttempts}
              </span>
            </div>
            <div class="mt-1 line-clamp-2 break-words" title={goal().goal}>
              {goal().goal}
            </div>
          </div>
        )}
      </Show>
      <div class="mx-2.5 mb-1.5 flex items-center gap-2 text-[12px] text-muted">
        <span class="flex gap-0.5">
          <span class="animate-blip h-1.5 w-1.5 rounded-full bg-accent [animation-delay:0ms]" />
          <span class="animate-blip h-1.5 w-1.5 rounded-full bg-accent [animation-delay:180ms]" />
          <span class="animate-blip h-1.5 w-1.5 rounded-full bg-accent [animation-delay:360ms]" />
        </span>
        <span class="truncate" role="status">
          {activityLabel()}
        </span>
        <span class="ml-auto font-mono tabular-nums">
          {formatClock(now() - (sessionState().promptStartedAt ?? now()))}
        </span>
      </div>
    </Show>
  );
}
