import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  onCleanup,
  untrack,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { suggestionDelayMs } from "../../../core/suggestions/settings";
import { sideQuestion } from "../../../core/side/types";
import {
  ArrowUp,
  Cpu,
  Folder,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Mic,
  MicOff,
  ScreenShare,
  SquareSlash,
  Square,
  ToggleLeft,
  ToggleRight,
  X,
} from "lucide-solid";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import {
  addDataAttachment,
  cancelPrompt,
  dismissSuggestion,
  requestSuggestion,
  openSide,
  changeSide,
  closeSide,
  cancelSide,
  sendSide,
  clearEditDraft,
  isActiveSessionLoading,
  openAttachment,
  pickFiles,
  removeAttachment,
  resolveDropped,
  sessionState,
  setComposerText,
  setConfigOption,
  state,
  submitPrompt,
  toggleVoice,
} from "../store";
import {
  CONFIG_ID_EFFORT,
  CONFIG_ID_MODE,
  CONFIG_ID_MODEL,
} from "../lib/config-ids";
import { effortMeta, modeMeta } from "../lib/meta";
import { flattenSelectOptions } from "../lib/config-options";
import Picker, { type PickerOption } from "./Picker";
import EffortGauge from "./EffortGauge";
import SlashPopup from "./SlashPopup";

/** Base64-encode dropped/pasted file bytes (chunked to stay under argument limits). */
function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function stageFileObject(sessionId: string, file: File): Promise<void> {
  const base64 = bytesToBase64(await file.arrayBuffer());
  addDataAttachment(
    sessionId,
    file.name || "attachment",
    file.type || "application/octet-stream",
    base64,
  );
}

/** `file://` URIs from a drop's uri-list payload (VS Code explorer drags carry these). */
function fileUrisFromDrop(dataTransfer: DataTransfer): string[] {
  const uriList =
    dataTransfer.getData("text/uri-list") ||
    dataTransfer.getData("application/vnd.code.uri-list");
  return uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 && !line.startsWith("#") && line.startsWith("file://"),
    );
}

export type HostCommand = {
  name: string;
  description: string;
  run: (args: string) => void;
};

export default function Composer(props: {
  side?: boolean;
  commands?: readonly HostCommand[];
  attachFolders?: () => void;
  droppedFileUri?: (file: File) => string | undefined;
}) {
  const commands = props.commands ?? [];
  const [slashIndex, setSlashIndex] = createSignal(0);
  const [dragging, setDragging] = createSignal(false);
  let help!: HTMLDialogElement;
  let textareaRef: HTMLTextAreaElement | undefined;

  const loading = () => isActiveSessionLoading();
  const side = () => sessionState().side;
  const reviewing = createMemo(
    () => !!props.side && side().review !== undefined,
  );
  const text = () =>
    props.side ? (side().review ?? side().draft) : sessionState().composerText;
  const busy = () => (props.side ? !!side().request : sessionState().busy);
  const stopping = () => !props.side && sessionState().stopping;
  const hasAttachments = () =>
    !props.side && sessionState().attachments.length > 0;
  createEffect(() => {
    if (!props.side) return;
    void state.activeSessionId;
    void reviewing();
    queueMicrotask(() => {
      autoresize();
      textareaRef?.focus();
    });
  });

  const canSuggest = createMemo(
    () =>
      !props.side &&
      !busy() &&
      !loading() &&
      !text() &&
      !hasAttachments() &&
      !state.voice.active &&
      !side().open &&
      !side().request &&
      !sessionState().queue.length &&
      !sessionState().viewingSubagent &&
      sessionState().editDraft === null,
  );
  const suggestion = () =>
    canSuggest() ? sessionState().suggestion?.text : undefined;
  createEffect(() => {
    if (props.side) return;
    const sessionId = state.activeSessionId;
    const id = sessionState().suggestion?.id;
    if (!sessionId || !id) return;
    if (!canSuggest()) {
      untrack(() => dismissSuggestion(sessionId));
      return;
    }
    const timer = setTimeout(
      () => requestSuggestion(sessionId, id),
      suggestionDelayMs,
    );
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    if (!props.side) dismissSuggestion();
  });
  createEffect(() => {
    if (!props.side) {
      void suggestion();
      queueMicrotask(autoresize);
    }
  });
  function acceptSuggestion() {
    const value = suggestion();
    if (!value || !textareaRef || textareaRef.value) return;
    setComposerText(value);
    queueMicrotask(() => {
      textareaRef?.focus();
      textareaRef?.setSelectionRange(value.length, value.length);
      autoresize();
    });
  }

  const matchingCommands = createMemo(() => {
    if (props.side) return [];
    const value = text();
    if (!value.startsWith("/") || value.includes("\n") || value.includes(" ")) {
      return [];
    }
    const needle = value.slice(1).toLowerCase();
    return [
      { name: "side", description: "Ask alongside the main chat" },
      { name: "help", description: "Show keyboard shortcuts" },
      { name: "voice", description: "Toggle mic · /voice on, off, or test" },
      ...commands,
      ...sessionState().commands.filter(
        (c) =>
          c.name !== "side" &&
          c.name !== "voice" &&
          c.name !== "help" &&
          !commands.some((command) => command.name === c.name),
      ),
    ].filter((cmd) => cmd.name.toLowerCase().startsWith(needle));
  });

  const selectOptions = createMemo(() =>
    sessionState().configOptions.filter(
      (o): o is Extract<SessionConfigOption, { type: "select" }> =>
        o.type === "select",
    ),
  );
  const booleanOptions = createMemo(() =>
    sessionState().configOptions.filter(
      (o): o is Extract<SessionConfigOption, { type: "boolean" }> =>
        o.type === "boolean",
    ),
  );

  function autoresize() {
    if (!textareaRef) {
      return;
    }
    textareaRef.style.height = "auto";
    textareaRef.style.height = `${Math.min(textareaRef.scrollHeight, 160)}px`;
  }

  // Queued edits, starter prompts and reused messages all land here.
  createEffect(() => {
    if (props.side) return;
    const draft = sessionState().editDraft;
    if (draft === null) {
      return;
    }
    setComposerText(draft);
    clearEditDraft();
    queueMicrotask(() => {
      autoresize();
      textareaRef?.focus();
    });
  });

  function submit() {
    if (loading()) {
      return;
    }
    if (props.side) {
      const value = text().trim();
      if (!value || busy()) return;
      if (reviewing()) return sendSide(value);
      const question = sideQuestion(value);
      if (question === "") {
        changeSide({ draft: "" });
        closeSide();
        return;
      }
      openSide(question ?? value);
      autoresize();
      return;
    }
    if (!text().trim() && sessionState().attachments.length === 0) {
      return;
    }
    const question = sideQuestion(text());
    if (question !== undefined) {
      setComposerText("");
      openSide(question);
      return;
    }
    if (text().trim().toLowerCase() === "/help") {
      showHelp();
      return;
    }
    const match = /^\/(\w+)(?:\s+(.+))?$/.exec(text().trim());
    const command = commands.find(
      (item) => item.name === match?.[1]?.toLowerCase(),
    );
    if (command && !sessionState().attachments.length) {
      setComposerText("");
      command.run(match?.[2] ?? "");
      return;
    }
    // While busy this queues instead of starting a new turn immediately.
    submitPrompt();
    queueMicrotask(autoresize);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (loading()) {
      return;
    }
    const dataTransfer = event.dataTransfer;
    const sessionId = state.activeSessionId;
    if (!dataTransfer || !sessionId) {
      return;
    }
    // Prefer path-backed URIs (VS Code explorer, some OS drags): the host can
    // stat them and send folders/files as resource links. Fall back to raw
    // File payloads (plain OS drops), where only the bytes are available.
    const uris = fileUrisFromDrop(dataTransfer);
    if (uris.length > 0) {
      resolveDropped(sessionId, uris);
      return;
    }
    for (const file of Array.from(dataTransfer.files)) {
      const uri = props.droppedFileUri?.(file);
      if (uri) uris.push(uri);
      else void stageFileObject(sessionId, file);
    }
    if (uris.length) resolveDropped(sessionId, uris);
  }

  function onPaste(event: ClipboardEvent) {
    if (loading()) {
      return;
    }
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) {
      return;
    }
    const sessionId = state.activeSessionId;
    if (!sessionId) {
      return;
    }
    event.preventDefault();
    for (const file of files) {
      void stageFileObject(sessionId, file);
    }
  }

  function applySlashCommand(name: string) {
    if (loading()) {
      return;
    }
    if (name === "side") {
      setComposerText("");
      openSide();
      return;
    }
    if (name === "help") {
      showHelp();
      return;
    }
    if (name === "voice" && text().trim().toLowerCase() === "/voice") {
      setComposerText("");
      toggleVoice();
      return;
    }
    const command = commands.find((item) => item.name === name);
    if (command && !sessionState().attachments.length) {
      setComposerText("");
      command.run("");
      return;
    }
    setComposerText(`/${name} `);
    textareaRef?.focus();
  }

  function showHelp() {
    setComposerText("");
    help.showModal();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (props.side && event.key === "Escape" && reviewing()) {
      event.stopPropagation();
      event.preventDefault();
      changeSide({ review: undefined });
      return;
    }
    if (!props.side && event.key === "Escape" && state.voice.active) {
      event.preventDefault();
      toggleVoice(false);
      if (sessionState().busy) cancelPrompt();
      return;
    }
    const matches = matchingCommands();
    if (matches.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % matches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + matches.length) % matches.length);
        return;
      }
      if (event.key === "Tab" || event.key === "Enter") {
        event.preventDefault();
        applySlashCommand(
          matches[Math.min(slashIndex(), matches.length - 1)].name,
        );
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setComposerText("");
        return;
      }
    }
    if (
      suggestion() &&
      (event.key === "Tab" || event.key === "Escape") &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Tab") acceptSuggestion();
      else dismissSuggestion();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div class="chat-composer relative shrink-0 border-t border-border bg-background p-2.5 pt-2">
      <Show
        when={
          !props.side &&
          (side().exchanges.length || side().request || side().draft)
        }
      >
        <button
          type="button"
          class="btn btn-ghost mb-1"
          onClick={() => openSide()}
        >
          <SquareSlash size={13} /> Side chat{" "}
          {side().permissions.length
            ? "· Needs your input"
            : side().request
              ? "· Working…"
              : "· Resume"}
        </button>
      </Show>
      <dialog
        ref={help}
        aria-label="Keyboard shortcuts"
        class="m-auto w-[min(24rem,92vw)] rounded-lg border border-border bg-background p-4 text-foreground shadow-lg backdrop:bg-black/40"
        onClose={() => textareaRef?.focus()}
      >
        <div class="mb-3 flex items-center justify-between">
          <h2 class="font-semibold">Keyboard shortcuts</h2>
          <button
            type="button"
            aria-label="Close shortcuts"
            class="rounded p-1 hover:bg-panel"
            onClick={() => help.close()}
          >
            <X size={16} />
          </button>
        </div>
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
          <For
            each={[
              ["Enter", "Send or queue a message"],
              ["Shift+Enter", "New line"],
              ["/", "Browse commands"],
              ["↑ ↓", "Move through commands"],
              ["Tab", "Accept a suggestion or select a command"],
              ["Esc", "Close shortcuts or dismiss commands"],
              ["/side", "Ask alongside the main chat"],
              ["/voice", "Toggle the microphone"],
              ...commands.map((c) => ["/" + c.name, c.description]),
            ]}
          >
            {(row) => (
              <>
                <dt>
                  <kbd class="rounded bg-code-bg px-1">{row[0]}</kbd>
                </dt>
                <dd class="text-muted">{row[1]}</dd>
              </>
            )}
          </For>
        </dl>
      </dialog>
      <Show when={!props.side && state.voice.text}>
        <div class="mb-1 flex h-7 items-center gap-2 px-1 text-[11px]">
          <span
            class="flex shrink-0 items-center gap-1.5 font-medium"
            classList={{
              "text-secondary": state.voice.active,
              "text-muted": !state.voice.active,
            }}
          >
            <Show when={state.voice.active}>
              <span class="h-1.5 w-1.5 rounded-full bg-success" />
            </Show>
            {state.voice.active ? "Voice" : "Mic off"}
            <Show when={state.voice.active && state.voice.screen}>
              <span
                title="Focused window screenshots enabled"
                aria-label="Focused window screenshots enabled"
                role="img"
              >
                <ScreenShare size={13} />
              </span>
            </Show>
          </span>
          <span
            class="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
            classList={{
              "text-muted": state.voice.active && !state.voice.live,
            }}
            ref={(el) =>
              createEffect(() => {
                const text = state.voice.text;
                el.scrollLeft = state.voice.live && text ? el.scrollWidth : 0;
              })
            }
            title={state.voice.text}
          >
            {state.voice.text}
          </span>
          <Show
            when={state.voice.active && sessionState().busy}
            fallback={
              <Show when={state.voice.active}>
                <button
                  type="button"
                  class="btn btn-ghost shrink-0"
                  title="Stop listening (Esc)"
                  onClick={() => toggleVoice(false)}
                >
                  Stop
                </button>
              </Show>
            }
          >
            <button
              class="btn btn-secondary shrink-0"
              onClick={() => {
                toggleVoice(false);
                cancelPrompt();
              }}
            >
              Stop all
            </button>
          </Show>
        </div>
      </Show>
      <SlashPopup
        commands={matchingCommands()}
        activeIndex={Math.min(
          slashIndex(),
          Math.max(0, matchingCommands().length - 1),
        )}
        onKeyDown={(event) => {
          if (event.key === "Tab") return;
          if (event.key === "Escape") textareaRef?.focus();
          onKeyDown(event);
        }}
        onSelect={(cmd) => applySlashCommand(cmd.name)}
      />
      <div
        class={`composer-box flex flex-col gap-2 rounded-lg border bg-input px-3 py-2 focus-within:border-focus ${
          dragging() ? "border-focus" : "border-input-border"
        }`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!props.side) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={props.side ? (e) => e.preventDefault() : onDrop}
      >
        <Show when={hasAttachments()}>
          <div class="flex flex-wrap gap-1">
            <For each={sessionState().attachments}>
              {(attachment) => (
                <span class="flex max-w-full items-center gap-1 rounded-md border border-border bg-panel px-1.5 py-0.5 text-[11.5px] text-accent">
                  <button
                    type="button"
                    class="flex min-w-0 cursor-pointer items-center gap-1 hover:underline"
                    title={`Open ${attachment.path ?? attachment.name}`}
                    onClick={() => openAttachment(attachment)}
                  >
                    <Show
                      when={attachment.kind === "image"}
                      fallback={
                        <Show
                          when={attachment.kind === "directory"}
                          fallback={<FileText size={11} class="shrink-0" />}
                        >
                          <Folder size={11} class="shrink-0" />
                        </Show>
                      }
                    >
                      <ImageIcon size={11} class="shrink-0" />
                    </Show>
                    <span class="truncate">{attachment.name}</span>
                  </button>
                  <button
                    type="button"
                    class="shrink-0 rounded text-muted hover:text-foreground"
                    title="Remove attachment"
                    onClick={() => removeAttachment(attachment.id)}
                  >
                    <X size={11} />
                  </button>
                </span>
              )}
            </For>
          </div>
        </Show>
        <Show when={reviewing()}>
          <div class="flex items-center justify-between text-xs font-medium text-accent">
            Review message to main
            <button
              type="button"
              class="chat-action"
              aria-label="Cancel handoff"
              title="Cancel handoff (Esc)"
              onClick={() => changeSide({ review: undefined })}
            >
              <X size={14} />
            </button>
          </div>
        </Show>
        <div class="flex min-w-0 items-start gap-2">
          <textarea
            ref={textareaRef}
            aria-label={
              props.side
                ? reviewing()
                  ? "Message for main"
                  : "Side question"
                : sessionState().busy
                  ? "Queue a follow-up"
                  : "Ask Hooman"
            }
            aria-autocomplete="list"
            aria-controls={
              matchingCommands().length ? "slash-commands" : undefined
            }
            aria-activedescendant={
              matchingCommands().length
                ? "slash-" +
                  Math.min(slashIndex(), matchingCommands().length - 1)
                : undefined
            }
            rows={1}
            aria-description={
              suggestion()
                ? "Tab to accept the suggestion, Escape to dismiss."
                : "Enter to send, Shift+Enter for a new line. Type / for commands."
            }
            onCompositionStart={() => {
              if (!props.side) dismissSuggestion();
            }}
            placeholder={
              loading()
                ? "Starting session…"
                : props.side
                  ? reviewing()
                    ? "Message for main…"
                    : "Ask a side question…"
                  : sessionState().busy
                    ? "Queue a follow-up…"
                    : (suggestion() ?? "Ask Hooman…")
            }
            disabled={loading()}
            classList={{ "[field-sizing:content]": !!suggestion() }}
            class="max-h-40 min-h-[22px] min-w-0 w-full resize-none border-none bg-transparent text-[13px] leading-relaxed text-input-foreground outline-none placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60"
            value={text()}
            onInput={(event) => {
              if (props.side)
                changeSide(
                  reviewing()
                    ? { review: event.currentTarget.value }
                    : { draft: event.currentTarget.value },
                );
              else setComposerText(event.currentTarget.value);
              setSlashIndex(0);
              autoresize();
            }}
            onKeyDown={onKeyDown}
            onPaste={props.side ? undefined : onPaste}
          />
          <Show when={suggestion()}>
            <button
              type="button"
              class="shrink-0 rounded border border-border bg-panel/60 px-1.5 py-0.5 text-[11px] font-medium text-muted hover:border-focus hover:text-foreground"
              aria-label="Accept prompt suggestion"
              title="Accept suggestion (Tab) · Dismiss (Esc)"
              onClick={acceptSuggestion}
            >
              Tab
            </button>
          </Show>
        </div>
        <div class="flex items-end gap-1">
          <Show when={props.side}>
            <span class="flex-1 truncate text-xs text-muted">
              {reviewing() ? "Esc to cancel" : "Esc to return to main"}
            </span>
          </Show>
          <div
            class="flex min-w-0 flex-1 flex-wrap items-center gap-1"
            classList={{ hidden: props.side }}
          >
            <Show
              when={!props.side && !loading()}
              fallback={
                <>
                  <div class="h-6 w-28 animate-pulse rounded-md border border-border bg-panel" />
                  <div class="h-6 w-24 animate-pulse rounded-md border border-border bg-panel" />
                  <div class="h-6 w-20 animate-pulse rounded-md border border-border bg-panel" />
                </>
              }
            >
              <For each={selectOptions()}>
                {(option) => {
                  const flat = flattenSelectOptions(option.options);
                  const isMode = option.id === CONFIG_ID_MODE;
                  const isEffort = option.id === CONFIG_ID_EFFORT;
                  const isModel = option.id === CONFIG_ID_MODEL;

                  const pickerOptions = (): PickerOption[] =>
                    flat.map((item) => {
                      if (isMode) {
                        const meta = modeMeta(item.value);
                        return {
                          value: item.value,
                          label: item.name,
                          icon: (
                            <Dynamic
                              component={meta.icon}
                              size={12}
                              class={meta.className}
                            />
                          ),
                        };
                      }
                      if (isEffort) {
                        const meta = effortMeta(item.value);
                        return {
                          value: item.value,
                          label: item.name,
                          description: item.description ?? undefined,
                          icon: (
                            <EffortGauge
                              bars={meta.bars}
                              class={meta.className}
                            />
                          ),
                        };
                      }
                      return {
                        value: item.value,
                        label: item.name,
                        description: item.description ?? undefined,
                      };
                    });

                  const triggerIcon = () => {
                    if (isMode) {
                      const meta = modeMeta(option.currentValue);
                      return <Dynamic component={meta.icon} size={12} />;
                    }
                    if (isEffort) {
                      const meta = effortMeta(option.currentValue);
                      return <EffortGauge bars={meta.bars} />;
                    }
                    if (isModel) {
                      return <Cpu size={12} />;
                    }
                    return undefined;
                  };

                  const triggerClass = () => {
                    if (isMode) return modeMeta(option.currentValue).className;
                    if (isEffort)
                      return effortMeta(option.currentValue).className;
                    return "";
                  };

                  const currentLabel = () =>
                    flat.find((item) => item.value === option.currentValue)
                      ?.name ?? option.currentValue;

                  return (
                    <Picker
                      icon={triggerIcon()}
                      className={triggerClass()}
                      label={currentLabel()}
                      value={option.currentValue}
                      options={pickerOptions()}
                      title={option.description ?? option.name}
                      onSelect={(value) => {
                        if (loading()) {
                          return;
                        }
                        setConfigOption(option.id, value);
                      }}
                    />
                  );
                }}
              </For>
              <For each={booleanOptions()}>
                {(option) => (
                  <button
                    type="button"
                    class="flex min-h-6 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11.5px] text-muted hover:bg-panel"
                    aria-pressed={option.currentValue}
                    title={option.description ?? option.name}
                    onClick={() => {
                      if (loading()) {
                        return;
                      }
                      setConfigOption(option.id, !option.currentValue, true);
                    }}
                  >
                    <Show
                      when={option.currentValue}
                      fallback={<ToggleLeft size={13} />}
                    >
                      <ToggleRight size={13} class="text-accent" />
                    </Show>
                    {option.name}
                  </button>
                )}
              </For>
            </Show>
          </div>
          <Show when={!props.side && (!text() || text() === "/")}>
            <button
              class="browse-commands btn-icon h-7 w-7 shrink-0"
              title="Browse commands (/)"
              aria-expanded={text() === "/"}
              disabled={loading()}
              onClick={() => {
                setSlashIndex(0);
                setComposerText(text() ? "" : "/");
                textareaRef?.focus();
              }}
            >
              <SquareSlash size={15} />
            </button>
          </Show>
          <Show when={!props.side}>
            <Show when={props.attachFolders}>
              <button
                type="button"
                class="btn-icon h-7 w-7 shrink-0"
                title="Attach folders"
                disabled={loading()}
                onClick={() => props.attachFolders?.()}
              >
                <Folder size={14} />
              </button>
            </Show>
            <button
              type="button"
              class="btn-icon h-7 w-7 shrink-0"
              title="Attach files"
              disabled={loading()}
              onClick={() => pickFiles()}
            >
              <Paperclip size={14} />
            </button>
            <button
              type="button"
              class="btn-icon h-7 w-7 shrink-0"
              classList={{
                "text-secondary bg-button-secondary": state.voice.active,
              }}
              disabled={loading() && !state.voice.active}
              aria-pressed={state.voice.active}
              aria-label={state.voice.active ? "Stop listening" : "Start voice"}
              title={
                state.voice.active
                  ? "Stop listening (/voice)"
                  : "Start voice (/voice)"
              }
              onClick={() => toggleVoice()}
            >
              <Show when={state.voice.active} fallback={<Mic size={15} />}>
                <MicOff size={15} />
              </Show>
            </button>
          </Show>
          <Show
            when={
              busy() && (props.side || (!text().trim() && !hasAttachments()))
            }
            fallback={
              <button
                type="button"
                class="btn btn-primary h-7 w-7 shrink-0 !rounded-md !px-0"
                disabled={loading() || (!text().trim() && !hasAttachments())}
                title={
                  props.side
                    ? reviewing()
                      ? "Send to main"
                      : "Send side question"
                    : sessionState().busy
                      ? "Queue (runs after the current turn)"
                      : "Send"
                }
                aria-label={
                  props.side
                    ? reviewing()
                      ? "Send to main"
                      : "Send side question"
                    : undefined
                }
                classList={{ "!w-auto !px-2": reviewing() }}
                onClick={submit}
              >
                <Show when={reviewing()} fallback={<ArrowUp size={15} />}>
                  Send to main
                </Show>
              </button>
            }
          >
            <button
              type="button"
              class="btn btn-primary h-7 w-7 shrink-0 !rounded-md !px-0"
              title={
                props.side
                  ? "Stop side answer"
                  : stopping()
                    ? "Stopping…"
                    : "Stop the current turn"
              }
              aria-label={
                props.side
                  ? "Stop side answer"
                  : stopping()
                    ? "Stopping"
                    : "Stop the current turn"
              }
              disabled={stopping()}
              onClick={() => (props.side ? cancelSide() : cancelPrompt())}
            >
              <Show
                when={stopping()}
                fallback={<Square size={11} fill="currentColor" />}
              >
                <Loader2 size={14} class="animate-spin-slow" />
              </Show>
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
}
