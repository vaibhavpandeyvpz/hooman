import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
} from "solid-js";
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
