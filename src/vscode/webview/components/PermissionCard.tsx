import { createSignal, For, onCleanup, Show } from "solid-js";
import { MessageCircleQuestion, ShieldAlert } from "lucide-solid";
import type { TranscriptItem } from "../store";
import { respondToPermission } from "../store";

function Countdown(props: { expiresAt: number; question: boolean }) {
  const secondsLeft = () =>
    Math.max(0, Math.ceil((props.expiresAt - Date.now()) / 1000));
  const [seconds, setSeconds] = createSignal(secondsLeft());
  const timer = setInterval(() => setSeconds(secondsLeft()), 250);
  onCleanup(() => clearInterval(timer));
  return (
    <span class="ml-auto text-xs font-normal tabular-nums text-muted">
      {props.question ? "Dismisses" : "Auto-denies"} in {seconds()}s
    </span>
  );
}

export default function PermissionCard(props: {
  item: Extract<TranscriptItem, { kind: "permission" }>;
}) {
  const isQuestion = () => props.item.question === true;
  return (
    <Show
      when={!props.item.resolvedNote}
      fallback={
        <div class="self-center text-[11.5px] text-muted">
          {props.item.resolvedNote}
        </div>
      }
    >
      <div
        role="group"
        aria-label={props.item.title}
        data-request-id={props.item.id}
        tabindex="-1"
        class={
          isQuestion()
            ? "self-stretch rounded-md border border-focus/50 bg-focus/10 px-3 py-2.5"
            : "self-stretch rounded-md border border-warning/50 bg-warning/10 px-3 py-2.5"
        }
      >
        <div class="flex flex-wrap items-center gap-1.5 font-medium break-all">
          <Show
            when={isQuestion()}
            fallback={<ShieldAlert size={14} class="text-warning" />}
          >
            <MessageCircleQuestion size={14} class="text-focus" />
          </Show>
          {props.item.title}
          <Show when={props.item.expiresAt}>
            {(expiresAt) => (
              <Countdown expiresAt={expiresAt()} question={isQuestion()} />
            )}
          </Show>
        </div>
        <Show when={props.item.detail}>
          <div class="mt-1 max-h-36 overflow-y-auto whitespace-pre-wrap break-all text-[12px] text-muted scroll-thin">
            {props.item.detail}
          </div>
        </Show>
        <div
          class={
            isQuestion()
              ? "mt-2 flex flex-col items-stretch gap-1.5"
              : "mt-2 flex flex-wrap gap-1.5"
          }
        >
          <For each={props.item.options}>
            {(option) => (
              <button
                type="button"
                class={`${
                  option.kind === "allow_once"
                    ? "btn btn-primary"
                    : "btn btn-secondary"
                }${isQuestion() ? " justify-start text-left" : ""}`}
                onClick={() =>
                  respondToPermission(
                    props.item.id,
                    option.optionId,
                    option.name,
                  )
                }
              >
                {option.name}
              </button>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
}
