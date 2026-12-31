import {
  onCleanup,
  onMount,
  createSignal,
  createEffect,
  createMemo,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";
import { ArrowDown, CircleAlert } from "lucide-solid";
import {
  type TranscriptItem,
  finalAssistantResponseIds,
  isActiveSessionLoading,
  latestCompletedAssistantId,
  sessionState,
  state,
  stickToBottomRequestId,
} from "../store";
import Find from "./Find";
import EmptyState from "./EmptyState";
import StartingSessionState from "./StartingSessionState";
import UserMessage from "./UserMessage";
import AssistantMessage from "./AssistantMessage";
import ThoughtBlock from "./ThoughtBlock";
import ToolCard from "./ToolCard";
import PermissionCard from "./PermissionCard";
import RetryCard from "./RetryCard";

export default function Transcript(props: {
  /** A supplied conversation is a read-only transcript, independent of the parent turn. */
  readOnlyItems?: TranscriptItem[];
  permissions?: Extract<TranscriptItem, { kind: "permission" }>[];
  onHandoff?: (text: string) => void;
  searching: boolean;
  closeSearch: () => void;
}) {
  const items = () => props.readOnlyItems ?? sessionState().items;
  let containerRef!: HTMLDivElement;
  let contentRef!: HTMLDivElement;
  const [scrolled, setScrolled] = createSignal(false);
  let lastFollowedTop: number | undefined;

  function measurePosition() {
    // A scroll event from followLatest can run after a chunk grows the feed
    // but before ResizeObserver. Only a change in position can unpin it.
    if (containerRef.scrollTop === lastFollowedTop) return;
    lastFollowedTop = undefined;
    const remaining =
      containerRef.scrollHeight -
      containerRef.clientHeight -
      containerRef.scrollTop;
    setScrolled(remaining > 32);
  }

  function followLatest() {
    // A notification may have focused an earlier request during a tab switch.
    if (containerRef.querySelector("[data-request-id]:focus")) return;
    containerRef.scrollTop = containerRef.scrollHeight;
    lastFollowedTop = containerRef.scrollTop;
    setScrolled(false);
  }

  // A large chunk, expanded status panel, or resized composer can move the bottom
  // by more than a screen. Use the reader's position *before* that layout change.
  onMount(() => {
    const observer = new ResizeObserver(() => {
      if (!scrolled()) followLatest();
      else measurePosition();
    });
    observer.observe(contentRef);
    observer.observe(containerRef);
    onCleanup(() => observer.disconnect());
  });

  // Explicit events return to the latest turn even after manual scrollback.
  // Coalesce bursts and cancel stale work when switching sessions.
  createEffect(() => {
    if (props.readOnlyItems) return;
    stickToBottomRequestId();
    void state.activeSessionId;
    const frame = requestAnimationFrame(followLatest);
    onCleanup(() => cancelAnimationFrame(frame));
  });

  // Surface fork/copy actions on the final response of every turn. While the
  // agent is streaming, hide them on the response that is still being written.
  const finalResponseIds = createMemo(() => {
    if (!props.readOnlyItems) return finalAssistantResponseIds();
    const ids = new Set<string>();
    if (props.onHandoff)
      items().forEach((item, i) => {
        if (
          item.kind === "assistant" &&
          (!items()[i + 1] || items()[i + 1]?.kind === "user")
        )
          ids.add(item.id);
      });
    return ids;
  });
  const streamingAssistantId = createMemo(() =>
    sessionState().busy ? latestCompletedAssistantId() : null,
  );
  // Revert requires the session to be idle (undoing files and trimming
  // history while a turn is streaming would race the live update).
  const canRevert = createMemo(() => !sessionState().busy);

  return (
    <>
      <Show when={props.searching}>
        <Find root={() => containerRef ?? null} close={props.closeSearch} />
      </Show>
      <div
        ref={containerRef}
        onScroll={measurePosition}
        class="chat-transcript scroll-thin flex flex-1 flex-col gap-2 overflow-y-auto p-2.5"
      >
        <div
          ref={contentRef}
          class="transcript-content flex shrink-0 min-h-full flex-col gap-[inherit]"
        >
          <Show when={!props.readOnlyItems && items().length === 0}>
            <Show when={isActiveSessionLoading()} fallback={<EmptyState />}>
              <StartingSessionState />
            </Show>
          </Show>
          <For each={items()}>
            {(item) => (
              <Switch>
                <Match when={item.kind === "user" && item}>
                  {(user) => (
                    <UserMessage
                      text={user().text}
                      attachments={user().attachments}
                      messageId={user().messageId}
                      readOnly={!!props.readOnlyItems}
                      canRevert={!props.readOnlyItems && canRevert()}
                    />
                  )}
                </Match>
                <Match when={item.kind === "assistant" && item}>
                  {(assistant) => (
                    <AssistantMessage
                      text={assistant().text}
                      onHandoff={props.onHandoff}
                      showActions={
                        finalResponseIds().has(assistant().id) &&
                        streamingAssistantId() !== assistant().id
                      }
                    />
                  )}
                </Match>
                <Match when={item.kind === "thought" && item}>
                  {(thought) => (
                    <ThoughtBlock
                      text={thought().text}
                      startedAt={thought().startedAt}
                      finishedAt={thought().finishedAt}
                    />
                  )}
                </Match>
                <Match
                  when={
                    item.kind === "tool" &&
                    (!item.subagent || !!item.subagent.finishedAt) &&
                    item
                  }
                >
                  {(tool) => <ToolCard item={tool()} />}
                </Match>
                <Match when={item.kind === "retry" && item}>
                  {(retry) => (
                    <RetryCard
                      retryInSeconds={retry().retryInSeconds}
                      attempt={retry().attempt}
                      maxAttempts={retry().maxAttempts}
                      error={retry().error}
                      errorDetail={retry().errorDetail}
                    />
                  )}
                </Match>
                <Match
                  when={
                    !props.readOnlyItems && item.kind === "permission" && item
                  }
                >
                  {(perm) => <PermissionCard item={perm()} />}
                </Match>
                <Match when={item.kind === "error" && item}>
                  {(error) => (
                    <div class="flex items-center gap-1.5 self-stretch rounded-md border border-error/50 px-2.5 py-1.5 text-[12.5px] text-error">
                      <CircleAlert size={14} />
                      {error().message}
                    </div>
                  )}
                </Match>
              </Switch>
            )}
          </For>
          <For each={props.permissions}>
            {(item) => <PermissionCard item={item} />}
          </For>
        </div>
      </div>
      <Show when={scrolled() && items().length > 0}>
        <button
          class="chat-action jump-latest"
          title="Jump to latest message"
          onClick={followLatest}
        >
          <ArrowDown size={16} />
        </button>
      </Show>
    </>
  );
}
