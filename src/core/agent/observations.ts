import { browserShortcut } from "./browser-shortcut.js";
import {
  ImageBlock,
  InvokeModelStage,
  JsonBlock,
  Message,
  TextBlock,
  ToolResultBlock,
  type ContentBlock,
  type Plugin,
} from "@strands-agents/sdk";
import type { Patch } from "../vision/regions.js";

// Only transient optimization data. Restored sessions always have full images.
const latest = new WeakMap<object, { id: string; patch?: Patch }>();
export function rememberFrame(agent: object, id: string, patch?: Patch) {
  latest.set(agent, { id, patch });
  return "\n[Window frame " + id + "]";
}

type Row = Record<string, unknown>;
function record(v: unknown): v is Row {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
// Encode a single contiguous edit against a complete snapshot in this request.
// Never follow chains of patches or refer to data lost during compaction.
export function snapshotEdit(before: string, after: string) {
  if (before === after)
    return "Unchanged from the last full snapshot in this session.";
  const a = before.split("\n"),
    b = after.split("\n");
  let first = 0,
    end = 0;
  while (first < a.length && a[first] === b[first]) first++;
  while (
    end < Math.min(a.length, b.length) - first &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const patch = {
    relativeTo: "last full snapshot in this session",
    keepFirstLines: first,
    replaceMiddleWith: b.slice(first, b.length - end),
    keepLastLines: end,
  };
  return JSON.stringify(patch).length < after.length * 0.75 ? patch : undefined;
}

// Keep the latest desktop snapshot fully actionable. For the previous
// observation, preserve earlier values only when the same nodes still exist.
function priorValues(before: unknown, after: unknown) {
  const edits: { path: string; previous: unknown }[] = [];
  function visit(a: unknown, b: unknown, path: string, depth: number): boolean {
    if (a === b) return true;
    if (depth > 40 || edits.length >= 12) return false;
    if (Array.isArray(a) && Array.isArray(b))
      return (
        a.length === b.length &&
        a.every((item, i) => visit(item, b[i], path + "[" + i + "]", depth + 1))
      );
    if (record(a) && record(b)) {
      const keys = Object.keys(a);
      return (
        keys.length === Object.keys(b).length &&
        keys.every(
          (k) =>
            Object.hasOwn(b, k) && visit(a[k], b[k], path + "." + k, depth + 1),
        )
      );
    }
    if (
      typeof a !== typeof b ||
      typeof a === "object" ||
      !/(?:\.value|\.text|\.checked|\.selected|\.enabled|\.focused)$/.test(path)
    )
      return false;
    edits.push({ path, previous: a });
    return true;
  }
  return visit(before, after, "tree", 0) ? edits : undefined;
}

function toolProjection(
  messages: readonly Message[],
  replacements: Map<ContentBlock, ContentBlock>,
) {
  const calls = new Map<string, { name: string; session?: string }>();
  const pages = new Map<string, string>();
  const trees = new Map<string, { normalized: string; data: Row }>();
  for (const message of messages)
    for (const block of message.content) {
      if (
        block.type === "toolUseBlock" &&
        (block.name === "browser" || block.name === "computer") &&
        record(block.input)
      ) {
        calls.set(block.toolUseId, {
          name: block.name,
          session:
            typeof block.input.session === "string"
              ? block.input.session
              : undefined,
        });
      }
      if (block.type !== "toolResultBlock" || block.status !== "success")
        continue;
      const call = calls.get(block.toolUseId);
      calls.delete(block.toolUseId);
      if (!call) continue;
      let changed = false;
      const content = block.content.map((part) => {
        if (part.type !== "jsonBlock" || !record(part.json)) return part;
        const result = part.json;
        if (
          call.name === "browser" &&
          call.session &&
          Array.isArray(result.$value)
        ) {
          const rows = result.$value.map((row) => {
            if (!record(row) || typeof row.snapshot !== "string") return row;
            const raw = row.snapshot;
            const base = pages.get(call.session!);
            const edit =
              base && raw.length > 160 ? snapshotEdit(base, raw) : undefined;
            if (!edit) {
              pages.set(call.session!, raw);
              return row;
            }
            changed = true;
            const { snapshot: _snapshot, ...rest } = row;
            return { ...rest, snapshotEdit: edit };
          });
          return changed
            ? new JsonBlock({
                json: { ...result, $value: rows } as JsonBlock["json"],
              })
            : part;
        }
        if (
          call.name === "computer" &&
          typeof result.session === "string" &&
          Array.isArray(result.results)
        ) {
          // Keep the newest actionable tree in full. Remove only superseded, equivalent
          // trees. Desktop refs are qualified by snapshot id and must never be reused.
          const rows = result.results.map((row) => {
            if (
              !record(row) ||
              row.command !== "snapshot" ||
              !row.ok ||
              !record(row.data) ||
              !row.data.tree
            )
              return row;
            const data = { ...row.data };
            const key = JSON.stringify([
              result.session,
              data.app,
              data.window_id ?? data.window,
            ]);
            const normalized = JSON.stringify(data.tree, (k, v) =>
              k === "ref_id" && typeof v === "string"
                ? v.replace(/^@s[^:]+:/, "@")
                : v,
            );
            const old = trees.get(key);
            if (old && normalized.length > 160) {
              const edits =
                old.normalized === normalized
                  ? []
                  : priorValues(
                      JSON.parse(old.normalized),
                      JSON.parse(normalized),
                    );
              if (
                edits &&
                JSON.stringify(edits).length + 120 <
                  old.normalized.length * 0.75
              ) {
                delete old.data.tree;
                old.data.observation = edits.length
                  ? "Only these values differed from the next snapshot. Use the latest refs."
                  : "Repeated tree. Use only the newer snapshot's refs.";
                if (edits.length) old.data.previousValues = edits;
              }
            }
            trees.set(key, { normalized, data });
            changed = true;
            return { ...row, data };
          });
          return changed
            ? new JsonBlock({
                json: { ...result, results: rows } as JsonBlock["json"],
              })
            : part;
        }
        return part;
      });
      if (changed)
        replacements.set(block, new ToolResultBlock({ ...block, content }));
    }
}

export function projectObservations(
  messages: readonly Message[],
  agent: object,
) {
  const replacements = new Map<ContentBlock, ContentBlock>();
  toolProjection(messages, replacements);
  const frames: { id: string; block: ImageBlock }[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    for (const [index, block] of message.content.entries()) {
      if (block.type !== "imageBlock") continue;
      const label = message.content[index - 1];
      if (label?.type !== "textBlock") continue;
      const id =
        /\[Window frame ([a-f0-9-]{36})\]\n\[Focused window at speech time\./.exec(
          label.text,
        )?.[1];
      if (!id) continue;
      frames.push({ id, block });
      // The native reference is only for matching, never part of the prompt.
      replacements.set(
        label,
        new TextBlock(label.text.replace("[Window frame " + id + "]\n", "")),
      );
    }
  }
  const current = frames.at(-1);
  const state = latest.get(agent);
  const patch = current && state?.id === current.id ? state.patch : undefined;
  const anchor = patch
    ? frames.slice(0, -1).find((f) => f.id === patch.base)
    : undefined;
  for (const frame of frames) {
    if (frame !== current && frame !== anchor)
      replacements.set(
        frame.block,
        new TextBlock("[Older window image omitted.]"),
      );
  }
  if (current && anchor && patch) {
    replacements.set(
      current.block,
      new TextBlock(
        patch.crops.length
          ? "[Only these regions of the earlier window frame changed. Coordinates are relative to its top left.]"
          : "[Window unchanged from the previous included image.]",
      ),
    );
  }
  if (!replacements.size) return messages;
  return messages.map((m) => {
    if (!m.content.some((b) => replacements.has(b))) return m;
    const content: ContentBlock[] = [];
    for (const block of m.content) {
      content.push(replacements.get(block) ?? block);
      if (block === current?.block && anchor && patch) {
        for (const {
          rect: { x, y, width, height },
          bytes,
        } of patch.crops) {
          content.push(
            new TextBlock(
              `[Changed area ${width}x${height} at (${x},${y}) in ${patch.width}x${patch.height}]`,
            ),
            new ImageBlock({ format: "jpeg", source: { bytes } }),
          );
        }
      }
    }
    return new Message({ ...m, content });
  });
}
export const observationPlugin: Plugin = {
  name: "hooman:observations",
  initAgent(agent) {
    agent.addMiddleware(InvokeModelStage.Input, (context) => ({
      ...context,
      model:
        browserShortcut(
          agent,
          context.messages,
          context.toolSpecs.some((s) => s.name === "browser"),
        ) ?? context.model,
      messages: projectObservations(context.messages, agent),
    }));
  },
};
