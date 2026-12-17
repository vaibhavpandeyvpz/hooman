import { Show } from "solid-js";

export function Section(props: {
  title: string;
  icon?: import("solid-js").JSX.Element;
  children: import("solid-js").JSX.Element;
}) {
  return (
    <section class="rounded-lg border border-border/80 bg-panel/35 p-3 sm:p-5">
      <div class="mb-4 flex items-center gap-2 text-sm font-medium text-foreground">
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
    <section class="rounded-lg border border-border/70 bg-panel/25 p-4">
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
    <label class="flex flex-col gap-1.5">
      <span class="text-xs font-medium text-foreground">{props.label}</span>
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
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      class="flex items-center justify-between rounded-lg border border-border bg-panel/30 px-3 py-2 text-sm hover:bg-panel"
      onClick={() => props.onChange(!props.checked)}
    >
      <span class="capitalize">{props.label}</span>
      <span
        class={`rounded-md px-2 py-0.5 text-[11px] ${props.checked ? "bg-button text-button-foreground" : "bg-button-secondary text-button-secondary-foreground"}`}
      >
        {props.checked ? "Enabled" : "Disabled"}
      </span>
    </button>
  );
}

/** Shared compact control height for settings toolbar rows (input + adjacent button). */
export const inputClass = "field-control";
export const primaryButtonClass = "btn btn-primary btn-control";
export const ghostButtonClass =
  "btn btn-ghost btn-control border border-border";
