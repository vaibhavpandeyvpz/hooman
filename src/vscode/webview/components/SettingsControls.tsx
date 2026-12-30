import { Check, ChevronRight, Pencil, Trash2, X } from "lucide-solid";
import { Show, onMount, createEffect } from "solid-js";

export function Section(props: {
  title: string;
  icon?: import("solid-js").JSX.Element;
  children: import("solid-js").JSX.Element;
}) {
  return (
    <section class="min-w-0 rounded-md border border-border bg-panel/25 p-3 sm:p-4">
      <div class="mb-3 flex items-center gap-2 text-[13px] font-semibold text-foreground">
        {props.icon}
        <span>{props.title}</span>
      </div>
      {props.children}
    </section>
  );
}

export function Subsection(props: {
  title: string;
  description?: string;
  children: import("solid-js").JSX.Element;
}) {
  return (
    <section class="rounded-md border border-border/70 bg-panel/25 p-3">
      <div class="mb-3">
        <div class="text-sm font-medium text-foreground">{props.title}</div>
        <Show when={props.description}>
          <div class="mt-1 text-xs leading-5 text-muted">
            {props.description}
          </div>
        </Show>
      </div>
      {props.children}
    </section>
  );
}

export function Field(props: {
  label: string;
  note?: string;
  error?: string;
  children: import("solid-js").JSX.Element;
}) {
  return (
    <label class="flex min-w-0 flex-col gap-1">
      <span class="text-[11px] font-medium text-muted">{props.label}</span>
      {props.children}
      <Show when={props.error}>
        <span class="text-[11px] leading-5 text-error">{props.error}</span>
      </Show>
      <Show when={!props.error && props.note}>
        <span class="text-[11px] leading-5 text-muted">{props.note}</span>
      </Show>
    </label>
  );
}

export function ToggleRow(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  description?: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      disabled={props.disabled}
      aria-checked={props.checked}
      aria-label={props.label}
      class="flex w-full min-w-0 items-center justify-between gap-3 rounded-md px-2 py-2 text-left enabled:hover:bg-list-hover-bg disabled:opacity-70"
      onClick={() => props.onChange(!props.checked)}
    >
      <span class="min-w-0 text-xs font-medium">
        {props.label}
        <Show when={props.description}>
          <span class="mt-0.5 block text-[11px] font-normal leading-4 text-muted">
            {props.description}
          </span>
        </Show>
      </span>
      <span
        aria-hidden="true"
        class="flex h-4 w-7 shrink-0 items-center rounded-full border p-0.5"
        classList={{
          "justify-end bg-button border-button": props.checked,
          "bg-input border-muted": !props.checked,
        }}
      >
        <span
          class="h-2.5 w-2.5 rounded-full"
          classList={{
            "bg-button-foreground": props.checked,
            "bg-muted": !props.checked,
          }}
        />
      </span>
    </button>
  );
}

/** Shared compact control height for settings toolbar rows (input + adjacent button). */
export const inputClass = "field-control";
export const primaryButtonClass = "btn btn-primary btn-control";
export const ghostButtonClass =
  "btn btn-ghost btn-control border border-border";

export function AdvancedOptions(props: {
  hint: string;
  hasError: boolean;
  children: import("solid-js").JSX.Element;
}) {
  let details!: HTMLDetailsElement;
  createEffect(() => {
    if (props.hasError) details.open = true;
  });
  return (
    <details
      ref={details}
      class="group mt-3 rounded-md border border-border open:bg-panel/25"
    >
      <summary class="flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2.5 hover:bg-list-hover-bg focus-visible:outline-1 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={14}
          class="shrink-0 text-muted group-open:rotate-90"
        />
        <span class="min-w-0">
          <span class="block text-xs font-medium">Advanced options</span>
          <span class="mt-0.5 block text-[11px] text-muted">{props.hint}</span>
        </span>
      </summary>
      <div class="grid gap-3 border-t border-border p-3 sm:grid-cols-2">
        {props.children}
      </div>
    </details>
  );
}

export function SummaryCard(props: {
  title: string;
  subtitle: string;
  accent?: string;
  isDefault?: boolean;
  goalJudge?: boolean;
  onEdit: () => void;
  onDelete?: () => void;
  onTest?: () => void;
  extraAction?: { label: string; onClick: () => void; disabled?: boolean };
}) {
  return (
    <div class="min-w-0 border-b border-border py-2 last:border-b-0">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0 flex-1 basis-40">
          <div class="flex min-w-0 items-center gap-1.5">
            <span title={props.title} class="truncate text-xs font-medium">
              {props.title}
            </span>
            <Show when={props.isDefault}>
              <span class="inline-flex shrink-0 items-center gap-0.5 rounded border border-secondary/30 bg-secondary/10 px-1 py-px text-[10px] font-medium leading-3 text-secondary">
                <Check size={10} strokeWidth={2.5} aria-hidden="true" />
                Default
              </span>
            </Show>
            <Show when={props.goalJudge}>
              <span class="shrink-0 rounded border border-border px-1 py-px text-[10px] font-medium leading-3 text-muted">
                Goal judge
              </span>
            </Show>
          </div>
          <div title={props.subtitle} class="truncate text-[11px] text-muted">
            {props.subtitle}
          </div>
          <Show when={props.accent}>
            <div class="mt-0.5 text-[11px] text-secondary">{props.accent}</div>
          </Show>
        </div>
        <div class="ml-auto flex flex-wrap items-center gap-1">
          <Show when={props.onTest}>
            <button
              type="button"
              class="btn btn-secondary"
              onClick={() => props.onTest?.()}
            >
              Test connection
            </button>
          </Show>
          <Show when={props.extraAction}>
            {(action) => (
              <button
                type="button"
                class="btn btn-secondary"
                disabled={action().disabled}
                onClick={action().onClick}
              >
                {action().label}
              </button>
            )}
          </Show>
          <button
            type="button"
            class="btn btn-ghost"
            aria-label={"Edit " + props.title}
            onClick={props.onEdit}
          >
            <Pencil size={13} /> Edit
          </button>
          <Show when={props.onDelete}>
            <button
              type="button"
              class="btn-icon hover:text-error"
              title={"Delete " + props.title}
              aria-label={"Delete " + props.title}
              onClick={props.onDelete}
            >
              <Trash2 size={13} />
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
}

export function Drawer(props: {
  title: string;
  children: import("solid-js").JSX.Element;
  onClose: () => void;
}) {
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  return (
    <dialog
      ref={dialog}
      aria-label={props.title}
      onCancel={props.onClose}
      class="m-0 ml-auto h-full max-h-full w-full max-w-xl border-0 p-0 bg-transparent text-foreground backdrop:bg-black/40"
    >
      <div class="flex h-full w-full max-w-2xl flex-col border-l border-border bg-[var(--vscode-editor-background)] shadow-2xl">
        <div class="flex items-center justify-between gap-2 border-b border-border bg-background px-3 py-2 sm:px-4">
          <div class="min-w-0 break-words text-sm font-semibold">
            {props.title}
          </div>
          <button
            type="button"
            class="btn-icon border border-border"
            aria-label="Close editor"
            onClick={props.onClose}
          >
            <X size={14} />
          </button>
        </div>
        <div class="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
          {props.children}
        </div>
      </div>
    </dialog>
  );
}

export function DrawerActions(props: {
  onCancel: () => void;
  onSave: () => void;
  saveLabel?: string;
}) {
  return (
    <div class="sticky bottom-0 mt-4 flex justify-end gap-2 border-t border-border bg-[var(--vscode-editor-background)] py-3">
      <button type="button" class={ghostButtonClass} onClick={props.onCancel}>
        Cancel
      </button>
      <button type="button" class={primaryButtonClass} onClick={props.onSave}>
        <Check size={14} /> {props.saveLabel ?? "Save"}
      </button>
    </div>
  );
}
