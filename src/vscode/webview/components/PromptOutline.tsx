import { createMemo, createSignal, For, Show, createEffect } from "solid-js";
import { List, Search, X } from "lucide-solid";
import { sessionState, state } from "../store";

export default function PromptOutline() {
  let dialog: HTMLDialogElement | undefined;
  const [open, setOpen] = createSignal(false);
  const [filter, setFilter] = createSignal("");
  const prompts = createMemo(() =>
    sessionState().items.filter((item) => item.kind === "user"),
  );
  const results = createMemo(() => {
    if (!open()) return [];
    const query = filter().trim().toLowerCase();
    return prompts()
      .map((item, index) => ({
        index,
        text:
          item.text ||
          item.attachments?.map((a) => a.name).join(", ") ||
          "Attachment",
      }))
      .filter((row) => row.text.toLowerCase().includes(query));
  });
  function jump(index: number) {
    dialog?.close();
    const target = document.querySelectorAll<HTMLElement>(
      ".transcript-content > .user-turn",
    )[index];
    target?.focus({ preventScroll: true });
    const feed = target?.closest<HTMLElement>(".chat-transcript");
    if (!feed || !target) return;
    feed.scrollBy({
      top:
        target.getBoundingClientRect().top -
        feed.getBoundingClientRect().top -
        12,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  createEffect(() => {
    void state.activeSessionId;
    dialog?.close();
  });
  return (
    <Show when={prompts().length > 1}>
      <button
        class="chat-action"
        title="Jump to prompt"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          setFilter("");
          dialog?.showModal();
        }}
      >
        <List size={16} />
        <span class="sr-only">Jump to prompt, </span>
        {prompts().length}
        <span class="sr-only"> prompts</span>
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        class="prompt-outline m-auto w-[min(32rem,92vw)] rounded-lg border border-border bg-background text-foreground shadow-lg backdrop:bg-black/40"
        aria-label="Jump to prompt"
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const controls = [
            ...e.currentTarget.querySelectorAll<HTMLElement>("input,ol button"),
          ];
          const current = controls.indexOf(
            document.activeElement as HTMLElement,
          );
          controls[
            (current + (e.key === "ArrowDown" ? 1 : -1) + controls.length) %
              controls.length
          ]?.focus();
        }}
      >
        <div class="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search size={16} class="text-muted" />
          <input
            type="search"
            aria-label="Filter prompts"
            placeholder="Jump to prompt…"
            class="min-w-0 flex-1 bg-transparent text-sm outline-none"
            value={filter()}
            onInput={(e) => setFilter(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.isComposing && results().length)
                jump(results()[0]!.index);
            }}
          />
          <button
            title="Close outline"
            class="chat-action"
            onClick={() => dialog?.close()}
          >
            <X size={15} />
          </button>
        </div>
        <ol class="scroll-thin max-h-[55vh] overflow-auto p-1.5 text-[13px]">
          <For
            each={results()}
            fallback={<li class="p-3 text-muted">No matching prompts</li>}
          >
            {(row) => (
              <li>
                <button
                  class="flex w-full items-baseline gap-3 rounded-md p-2 text-left hover:bg-list-hover-bg"
                  onClick={() => jump(row.index)}
                >
                  <span class="min-w-5 text-right font-mono text-xs text-muted">
                    {row.index + 1}
                  </span>
                  <span class="line-clamp-2 break-all">{row.text}</span>
                </button>
              </li>
            )}
          </For>
        </ol>
      </dialog>
    </Show>
  );
}
