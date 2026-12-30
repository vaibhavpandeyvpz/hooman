import {
  TextBlock,
  type ContentBlock,
  type Message,
} from "@strands-agents/sdk";
import { STEERING_PREFACE } from "../agent/turn-steering.js";
import { commandText } from "../prompts/commands.js";
import { GOAL_FEEDBACK } from "../prompts/goal.js";
import { voiceTranscript } from "../voice/prompt.js";

// A common view of SDK blocks and their snapshot representation. Reading a
// session list or search excerpt never has to decode media or load an agent.
type Part = {
  type: string;
  text?: unknown;
  name?: string;
  format?: string;
  toolUseId?: string;
};
type Row<T extends Part> = { role: string; content: readonly T[] };
type Media = "rich" | "labels";

function syntheticMode<T extends Part>(rows: readonly Row<T>[], i: number) {
  const request = rows[i],
    call = rows[i + 1],
    result = rows[i + 2],
    reply = rows[i + 3];
  if (
    request?.role !== "user" ||
    call?.role !== "assistant" ||
    result?.role !== "user" ||
    reply?.role !== "assistant"
  )
    return false;
  const tool = call.content[0],
    out = result.content[0];
  if (
    tool?.type !== "toolUseBlock" ||
    tool.name !== "switch_mode" ||
    !tool.toolUseId?.startsWith("synthetic-switch-mode-") ||
    out?.type !== "toolResultBlock" ||
    out.toolUseId !== tool.toolUseId
  )
    return false;
  const mode = /^Switch the session to (\S+) mode\.$/.exec(
    String(request.content[0]?.text ?? ""),
  )?.[1];
  return (
    !!mode &&
    [request, call, result, reply].every((m) => m.content.length === 1) &&
    reply.content[0]?.text ===
      `${mode} mode is now active. I will continue in ${mode} mode without requesting another switch.`
  );
}

export function attachmentLabel(name: string) {
  return "[attachment] " + (name.split(/[\\/]/).at(-1) || "file");
}

export function mediaName(block?: Part) {
  if (block?.type === "documentBlock") return block.name || "document";
  if (
    block?.type === "imageBlock" ||
    block?.type === "videoBlock" ||
    block?.type === "audioBlock"
  )
    return block.type.slice(0, -5) + (block.format ? "." + block.format : "");
}

function fallbackName(text: string) {
  if (!text.endsWith("You can inspect this file using tools if needed."))
    return;
  return /^Attached (?:image|video|audio|pdf|file) not forwarded natively to the model:\n- label: ([^\n]+)\n/.exec(
    text,
  )?.[1];
}

// CLI file metadata precedes a media block or a model-capability fallback.
// Keep arbitrary pasted JSON intact unless the matching attachment follows.
function attachmentInfo(text: string, next?: Part) {
  if (!text.startsWith('{"path":')) return;
  try {
    const data = JSON.parse(text);
    if (typeof data.path !== "string") return;
    if (
      data.kind === "attachment" &&
      data.skipped === true &&
      typeof data.reason === "string"
    )
      return {
        label: attachmentLabel(data.path) + " · " + data.reason,
        paired: false,
      };
    if (
      typeof data.kind === "string" &&
      typeof data.format === "string" &&
      typeof data.size_bytes === "number" &&
      ((next?.type === data.kind + "Block" && mediaName(next)) ||
        fallbackName(typeof next?.text === "string" ? next.text : ""))
    )
      return { label: attachmentLabel(data.path), paired: true };
  } catch {
    /* Plain user text. */
  }
}

function displayText(text: string) {
  const fallback = fallbackName(text);
  if (fallback)
    return attachmentLabel(fallback) + " · File content unavailable";
  const link =
    /^\[resource_link ([^\n]+?)\]\([a-z][a-z0-9+.-]*:\/\/[^\n]+\)(?: \([^\n]+\))?(?:\n|$)/i.exec(
      text,
    );
  if (link) return attachmentLabel(link[1]!);
  const resource =
    /^Attached resource ([a-z][a-z0-9+.-]*:\/\/[^\n]+?)(?: \([^\n]+\))?:\n\n/i.exec(
      text,
    );
  if (resource) return attachmentLabel(resource[1]!);
  return commandText(text);
}

// The index is the original snapshot position, even for split steering batches.
function* project<T extends Part>(
  rows: readonly Row<T>[],
  media: Media,
  makeText: (text: string) => T,
) {
  for (let index = 0; index < rows.length; index++) {
    if (syntheticMode(rows, index)) {
      index += 3;
      continue;
    }
    const { role, content: blocks } = rows[index]!;
    const steering =
      role === "user" &&
      blocks[0]?.text === STEERING_PREFACE &&
      typeof blocks[1]?.text === "string" &&
      blocks[1].text.startsWith("\n\n1. ");
    let content: T[] = [];
    let number = 1;
    for (let i = steering ? 1 : 0; i < blocks.length; i++) {
      const block = blocks[i]!;
      const name = mediaName(block);
      if (name && (media === "labels" || role === "assistant")) {
        content.push(makeText(attachmentLabel(name)));
        continue;
      }
      if (
        role !== "user" ||
        block.type !== "textBlock" ||
        typeof block.text !== "string"
      ) {
        content.push(block);
        continue;
      }
      if (block.text.startsWith(GOAL_FEEDBACK)) continue;
      let text = block.text;
      const prefix = "\n\n" + number + ". ";
      if (steering && text.startsWith(prefix)) {
        if (content.length) yield { index, role, content };
        content = [];
        number++;
        text = text.slice(prefix.length);
      }
      const next = blocks[i + 1];
      const info = attachmentInfo(text, next);
      if (info) {
        if (!info.paired) content.push(makeText(info.label));
        else if (media === "labels" && mediaName(next)) {
          content.push(makeText(info.label));
          i++;
        }
        continue;
      }
      const voice = voiceTranscript(text);
      if (voice?.screenshot && next?.type === "imageBlock") i++;
      let visible = voice?.text ?? displayText(text);
      if (steering && !voice)
        visible = visible.replace(
          /^\[attachment\] (.+)$/gm,
          (_, path: string) => attachmentLabel(path),
        );
      if (visible)
        content.push(visible === block.text ? block : makeText(visible));
    }
    if (content.length) yield { index, role, content };
  }
}

export function* transcriptMessages(
  messages: readonly Message[],
  media: Media = "rich",
): Generator<Pick<Message, "role" | "content">> {
  const rows = messages.map((m) => ({
    role: m.role,
    content: m.content.filter(
      (b) => b.type !== "cachePointBlock" && b.type !== "injectedBlock",
    ),
  }));
  for (const { index, content } of project<ContentBlock>(
    rows,
    media,
    (text) => new TextBlock(text),
  )) {
    const original = messages[index]!;
    yield content.length === original.content.length &&
    content.every((b, i) => b === original.content[i])
      ? original
      : { role: original.role, content };
  }
}

function savedPart(value: unknown): Part[] {
  if (typeof value === "string") return [{ type: "textBlock", text: value }];
  if (!value || typeof value !== "object") return [];
  const block = value as Record<string, unknown>;
  if (
    typeof block.text === "string" &&
    (!block.type || block.type === "textBlock")
  )
    return [{ type: "textBlock", text: block.text }];
  for (const key of [
    "toolUse",
    "toolResult",
    "image",
    "document",
    "audio",
    "video",
  ]) {
    const item = block[key];
    if (!item || typeof item !== "object") continue;
    const { name, format, toolUseId } = item as Record<string, unknown>;
    return [
      {
        type: key + "Block",
        name: typeof name === "string" ? name : undefined,
        format: typeof format === "string" ? format : undefined,
        toolUseId: typeof toolUseId === "string" ? toolUseId : undefined,
      },
    ];
  }
  return [];
}

export function* snapshotTranscript(
  messages: readonly { role?: unknown; content?: unknown; index: number }[],
) {
  const rows = messages.map(({ role, content }) => ({
    role: typeof role === "string" ? role : "",
    content: Array.isArray(content)
      ? content.flatMap(savedPart)
      : savedPart(content),
  }));
  for (const { role, index, content } of project<Part>(
    rows,
    "labels",
    (text) => ({ type: "textBlock", text }),
  )) {
    const text = content
      .filter((b) => b.type === "textBlock")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (text) yield { role, index: messages[index]!.index, text };
  }
}
