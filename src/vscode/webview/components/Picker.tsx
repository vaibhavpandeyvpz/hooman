import {
  createEffect,
  createSignal,
  For,
  onCleanup,
  Show,
  type JSX,
} from "solid-js";
import { Check, ChevronDown } from "lucide-solid";

export interface PickerOption {
  value: string;
  label: string;
  description?: string;
  icon?: JSX.Element;
}

/**
 * A compact dropdown used for the composer's mode/model/effort
 * selectors — replaces the bare native `<select>` with a menu that can show
 * per-option icons/descriptions and match the trigger's icon/color styling.
 */
export default function Picker(props: {
  icon?: JSX.Element;
  label: string;
  className?: string;
  value: string;
  options: PickerOption[];
  onSelect: (value: string) => void;
  title?: string;
}) {
  const [query, setQuery] = createSignal("");
  const matches = () =>
    props.options.filter((option) =>
      (option.label + " " + (option.description ?? ""))
        .toLowerCase()
        .includes(query().trim().toLowerCase()),
    );
  const [open, setOpen] = createSignal(false);
  let rootRef: HTMLDivElement | undefined;

  let trigger!: HTMLButtonElement;
  let menu!: HTMLDivElement;
  createEffect(() => {
    if (!open()) {
      setQuery("");
      return;
    }
    const closeOutside = (event: Event) => {
      if (!rootRef?.contains(event.target as Node)) setOpen(false);
    };
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      menu.style.maxHeight = Math.max(0, Math.min(224, rect.top - 12)) + "px";
      menu.style.left =
        Math.min(0, window.innerWidth - rect.left - menu.offsetWidth - 8) +
        "px";
    };
    queueMicrotask(() => {
      if (!open()) return;
      position();
      (
        menu.querySelector("input") ??
        menu.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ??
        menu.querySelector("button")
      )?.focus();
    });
    window.addEventListener("resize", position);
    document.addEventListener("mousedown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    onCleanup(() => {
      window.removeEventListener("resize", position);
      document.removeEventListener("mousedown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
    });
  });

  return (
    <div
      class="relative min-w-0"
      ref={rootRef}
      onKeyDown={(event) => {
        if (!open()) return;
        if (event.target instanceof HTMLInputElement && event.key === "Enter") {
          event.preventDefault();
          menu.querySelector("button")?.click();
          return;
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.focus();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const options = Array.from(menu.querySelectorAll("button"));
          const index = options.indexOf(event.target as HTMLButtonElement);
          const offset = event.key === "ArrowDown" ? 1 : -1;
          if (!options.length) return;
          options[
            index < 0
              ? offset === 1
                ? 0
                : options.length - 1
              : (index + offset + options.length) % options.length
          ]?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-expanded={open()}
        title={props.title}
        class={`flex max-w-full min-h-6 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11.5px] hover:bg-panel ${props.className ?? ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        {props.icon}
        <span class="max-w-[min(9em,26vw)] truncate">{props.label}</span>
        <ChevronDown size={11} class="opacity-60" />
      </button>
      <Show when={open()}>
        <div
          ref={menu}
          class="absolute bottom-full left-0 z-10 mb-1 w-max max-w-[min(22rem,90vw)] min-w-[11em] overflow-y-auto rounded-md border border-border bg-panel py-1 shadow-lg scroll-thin"
        >
          <Show when={props.options.length >= 6}>
            <div class="sticky top-0 bg-panel p-1">
              <input
                type="search"
                class="field-control"
                aria-label="Filter choices"
                placeholder="Filter choices"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
            </div>
          </Show>
          <For
            each={matches()}
            fallback={
              <div role="status" class="px-2 py-1 text-xs text-muted">
                No matches
              </div>
            }
          >
            {(option) => (
              <button
                type="button"
                aria-pressed={option.value === props.value}
                title={option.description ?? option.label}
                class={`flex w-full items-center gap-2 px-2.5 py-1 text-left text-[12px] hover:bg-list-active-bg hover:text-list-active-fg ${option.value === props.value ? "bg-list-active-bg text-list-active-fg" : ""}`}
                onClick={() => {
                  trigger.focus();
                  props.onSelect(option.value);
                  setOpen(false);
                }}
              >
                {option.icon}
                <span class="min-w-0 flex-1 truncate">{option.label}</span>
                <Show when={option.value === props.value}>
                  <Check size={12} />
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
