import { createEffect, For, Show } from "solid-js";
import { Loader2, X } from "lucide-solid";
import { activateTab, closeTab, state } from "../store";

import { createSessionActions, SessionRename } from "./SessionActions";

export default function TabStrip() {
  const actions = createSessionActions("tab");
  let scroller: HTMLDivElement | undefined;
  const tabRefs = new Map<string, HTMLButtonElement>();

  createEffect(() => {
    const activeSessionId = state.activeSessionId;
    void state.tabs.length; // Track tab count changes in this effect.
    queueMicrotask(() => {
      if (!activeSessionId) return;
      const tab = tabRefs.get(activeSessionId);
      tab?.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
        block: "nearest",
        inline: "nearest",
      });
    });
  });

  return (
    <div class="flex shrink-0 items-stretch border-y border-[var(--vscode-editorGroupHeader-tabsBorder,var(--vscode-panel-border,var(--vscode-widget-border,transparent)))] bg-[var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-sideBar-background))]">
      <actions.Menu />
      <div
        ref={scroller}
        class="scroll-thin min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
      >
        <div class="flex min-w-max">
          <For each={state.tabs}>
            {(tab) => {
              const active = () => state.activeSessionId === tab.sessionId;
              return (
                <button
                  ref={(el) => tabRefs.set(tab.sessionId, el)}
                  type="button"
                  class={`group relative flex h-9 min-w-32 max-w-64 shrink-0 items-center gap-1.5 border-r border-[var(--vscode-editorGroupHeader-tabsBorder,var(--vscode-panel-border,var(--vscode-widget-border,transparent)))] px-3 text-[12px] ${
                    active()
                      ? "bg-[var(--vscode-tab-activeBackground,var(--vscode-editor-background))] text-[var(--vscode-tab-activeForeground,var(--vscode-foreground))]"
                      : "bg-[var(--vscode-tab-inactiveBackground,var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-sideBar-background)))] text-[var(--vscode-tab-inactiveForeground,var(--vscode-descriptionForeground))] hover:bg-[var(--vscode-tab-hoverBackground,var(--vscode-list-hoverBackground,var(--vscode-tab-inactiveBackground,var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-sideBar-background)))))] hover:text-[var(--vscode-tab-hoverForeground,var(--vscode-foreground))]"
                  }`}
                  title={tab.title}
                  aria-pressed={active()}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Delete") closeTab(tab.sessionId);
                    if (
                      event.key === "ArrowRight" ||
                      event.key === "ArrowLeft"
                    ) {
                      const offset = event.key === "ArrowRight" ? 1 : -1;
                      const next =
                        state.tabs[
                          (state.tabs.indexOf(tab) +
                            offset +
                            state.tabs.length) %
                            state.tabs.length
                        ];
                      if (next) tabRefs.get(next.sessionId)?.focus();
                    }
                  }}
                  onContextMenu={(e) => actions.open(e, tab)}
                  onDblClick={() => {
                    if (!tab.pending) actions.rename(tab.sessionId);
                  }}
                  onClick={() => {
                    if (!active()) activateTab(tab.sessionId);
                  }}
                >
                  <Show when={active()}>
                    <span class="absolute inset-x-0 top-0 h-0.5 bg-[var(--vscode-tab-activeBorderTop,var(--vscode-tab-activeBorder,var(--color-primary)))]" />
                  </Show>
                  <Show when={tab.busy || tab.loading}>
                    <Loader2
                      size={11}
                      class="shrink-0 animate-spin-slow text-accent"
                      aria-label={tab.loading ? "Loading" : "Busy"}
                    />
                  </Show>
                  <Show
                    when={actions.editing() === tab.sessionId}
                    fallback={
                      <span class="min-w-0 flex-1 truncate text-left leading-normal">
                        {tab.title}
                      </span>
                    }
                  >
                    <SessionRename
                      target={tab}
                      done={() => actions.rename(undefined)}
                    />
                  </Show>
                  <Show when={tab.unread}>
                    <span
                      class="h-2 w-2 shrink-0 rounded-full bg-[var(--vscode-tab-unfocusedActiveBorder,var(--vscode-tab-activeBorder,var(--color-secondary)))]"
                      title="Unread background activity"
                    />
                  </Show>
                  <Show when={(tab.pendingPermissions ?? 0) > 0}>
                    <span
                      class="shrink-0 rounded-sm bg-warning px-1 py-0.5 text-[10px] font-medium leading-none text-black"
                      title={`${tab.pendingPermissions} pending permission prompt${(tab.pendingPermissions ?? 0) === 1 ? "" : "s"}`}
                    >
                      {tab.pendingPermissions}
                    </span>
                  </Show>
                  <span
                    title={"Close " + tab.title}
                    class="shrink-0 rounded-sm p-1 text-inherit opacity-70 hover:bg-[var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground,transparent))] hover:opacity-100"
                    onClick={(event) => {
                      event.stopPropagation();
                      closeTab(tab.sessionId);
                    }}
                  >
                    <X size={11} />
                  </span>
                </button>
              );
            }}
          </For>
        </div>
      </div>
    </div>
  );
}
