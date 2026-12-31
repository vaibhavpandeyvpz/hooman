import { For, Show } from "solid-js";
import {
  Folder,
  FileText,
  MessageSquarePlus,
  Image as ImageIcon,
  Undo2,
} from "lucide-solid";
import type { AttachmentInfo } from "../../src/shared/protocol";
import { createFileReferenceLink } from "../lib/file-reference-check";
import { fileReferences } from "../lib/file-references";
import CopyButton from "./CopyButton";
import {
  prefillComposer,
  openLink,
  openAttachment,
  revertTurn,
} from "../store";

function UserFileReference(props: { path: string }) {
  const linked = createFileReferenceLink(() => props.path);
  return (
    <Show when={linked()} fallback={props.path}>
      <button
        type="button"
        class="text-accent hover:underline"
        onClick={() => openLink(props.path)}
      >
        {/[\\/]$/.test(props.path) ? (
          <Folder size={11} class="mr-0.5 inline" />
        ) : (
          <FileText size={11} class="mr-0.5 inline" />
        )}
        {props.path}
      </button>
    </Show>
  );
}

export default function UserMessage(props: {
  text: string;
  attachments?: AttachmentInfo[];
  /** This turn's ACP `messageId` (agent-generated, per the MessageId RFD); undefined for replayed/historical turns. */
  messageId?: string;
  /** Whether reverting is currently allowed (hidden while the session is busy). */
  canRevert?: boolean;
  readOnly?: boolean;
}) {
  return (
    <div class="user-turn flex w-full flex-col items-end" tabindex="-1">
      <div class="max-w-[92%] rounded-md border border-border bg-input px-3.5 py-2 text-[13px] leading-relaxed">
        <Show when={props.text}>
          <div class="whitespace-pre-wrap break-words">
            <For each={props.text.split(/(```[\s\S]*?(?:```|$))/g)}>
              {(part) =>
                part.startsWith("```") ? (
                  part
                ) : (
                  <For each={fileReferences(part)}>
                    {(ref) =>
                      ref.file ? (
                        <UserFileReference path={ref.value} />
                      ) : (
                        ref.value
                      )
                    }
                  </For>
                )
              }
            </For>
          </div>
        </Show>
        <Show when={props.attachments?.length}>
          <div class={`flex flex-wrap gap-1 ${props.text ? "mt-1.5" : ""}`}>
            <For each={props.attachments}>
              {(attachment) => (
                <button
                  type="button"
                  class="flex max-w-full cursor-pointer items-center gap-1 rounded-md border border-border bg-panel px-1.5 py-0.5 text-[11.5px] text-accent hover:border-focus hover:underline"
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
              )}
            </For>
          </div>
        </Show>
      </div>
      <div class="mt-1 flex items-center justify-end gap-0.5">
        <Show when={props.text}>
          <CopyButton label="Copy prompt" text={props.text} />
          <Show when={!props.readOnly}>
            <button
              class="chat-action"
              title="Add prompt text to composer"
              onClick={() => prefillComposer(props.text)}
            >
              <MessageSquarePlus size={14} />
            </button>
          </Show>
        </Show>
        <Show when={props.messageId && props.canRevert}>
          <button
            type="button"
            class="chat-action"
            title="Revert to before this message: undoes file changes made from here on and returns the message to the composer"
            aria-label="Revert to before this message"
            onClick={() => revertTurn(props.messageId!)}
          >
            <Undo2 size={14} />
          </button>
        </Show>
      </div>
    </div>
  );
}
