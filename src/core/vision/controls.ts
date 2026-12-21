import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { basePath } from "../utils/paths.js";
import { resolveAgentDesktopExecutable } from "../tools/credentials/backends/desktop.js";
import type { WindowInfo } from "./window.js";

export type Control = {
  role: string;
  name: string;
  ref: string;
  identity: string;
};
type Rect = { x: number; y: number; width: number; height: number };
function rect(value: unknown): value is Rect {
  const r = value as Rect;
  return (
    !!r &&
    [r.x, r.y, r.width, r.height].every(Number.isFinite) &&
    r.width > 0 &&
    r.height > 0
  );
}
function overlaps(r: Rect, w: Rect) {
  return (
    r.x < w.x + w.width &&
    r.x + r.width > w.x &&
    r.y < w.y + w.height &&
    r.y + r.height > w.y
  );
}
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// Canonical accessibility roles and states are protocol fields. Labels stay in
// their original script. Selection and ranking never inspect the transcript.
export function safeLabel(name: unknown): name is string {
  return (
    typeof name === "string" &&
    !!name.trim() &&
    name.length <= 96 &&
    !/[\p{Cc}\p{Bidi_Control}]|\p{Nd}{5}|https?:\/\/|\S+@\S+/iu.test(name)
  );
}
export function candidates(data: unknown, target: WindowInfo): Control[] {
  if (
    !object(data) ||
    data.complete !== true ||
    !object(data.window) ||
    data.window.id !== target.id ||
    data.window.title !== target.title ||
    data.app !== target.app ||
    typeof data.snapshot_id !== "string" ||
    !object(data.tree) ||
    !rect(data.tree.bounds)
  )
    return [];
  const root = data.tree.bounds,
    prefix = "@" + data.snapshot_id + ":";
  const seen = new Map<string, Control | null>();
  function visit(node: unknown, priority = false) {
    if (!object(node)) return;
    const states = Array.isArray(node.states) ? node.states : [];
    if (
      node.visible === false ||
      node.enabled === false ||
      node.offscreen === true ||
      states.some((s) =>
        [
          "disabled",
          "hidden",
          "invisible",
          "offscreen",
          "off_screen",
          "protected",
          "password",
        ].includes(s),
      )
    )
      return;
    if (
      object(node.native_id) &&
      node.native_id.kind === "automation_id" &&
      node.native_id.value === "TitleBar"
    )
      return;
    const { role, name, ref_id: ref, bounds } = node;
    const preferred =
      priority ||
      states.includes("focused") ||
      role === "dialog" ||
      role === "toolbar" ||
      role === "menu";
    if (
      typeof role === "string" &&
      ["button", "tab", "tabitem", "menuitem", "link"].includes(role) &&
      safeLabel(name) &&
      rect(bounds) &&
      overlaps(bounds, root) &&
      typeof ref === "string" &&
      ref.startsWith(prefix) &&
      /^@s[\w-]+:e\d+$/.test(ref) &&
      Array.isArray(node.available_actions) &&
      node.available_actions.includes("Click")
    ) {
      const key = name.trim().normalize("NFC");
      const identity = JSON.stringify([
        role,
        name,
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        node.native_id,
      ]);
      const control = { name, role, ref, identity };
      // Never hide a duplicate by truncating the tree before checking uniqueness.
      seen.set(key, seen.has(key) ? null : control);
      if (preferred) preferredRefs.add(ref);
    }
    if (Array.isArray(node.children))
      for (const child of node.children)
        visit(child, preferred && role !== "window");
  }
  const preferredRefs = new Set<string>();
  visit(data.tree);
  return [...seen.values()]
    .filter((v): v is Control => !!v)
    .sort(
      (a, b) =>
        Number(preferredRefs.has(b.ref)) - Number(preferredRefs.has(a.ref)),
    )
    .slice(0, 32);
}

export function stillPresent(original: Control, current: Control[]) {
  return current.some(
    (c) =>
      c.identity === original.identity &&
      c.role === original.role &&
      c.name === original.name,
  );
}
// Keep voice refs separate from normal desktop sessions. Agent Desktop creates
// its own private directory and enforces platform ownership checks.
export function controlsHome() {
  return join(basePath(), "voice-desktop");
}
export async function readControls(
  target: WindowInfo,
  signal: AbortSignal,
): Promise<Control[]> {
  try {
    const binary = await resolveAgentDesktopExecutable();
    if (!binary || signal.aborted) return [];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AGENT_DESKTOP_HOME: controlsHome(),
    };
    delete env.AGENT_DESKTOP_SESSION;
    delete env.AGENT_DESKTOP_TRACE;
    const { stdout } = await promisify(execFile)(
      binary,
      [
        "snapshot",
        "--window-id",
        target.id,
        "--interactive-only",
        "--compact",
        "--include-bounds",
        "--timeout-ms",
        "650",
      ],
      {
        signal,
        env,
        timeout: 850,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    const result = JSON.parse(stdout);
    if (result.ok) return candidates(result.data, target);
  } catch {
    // Unavailable or incomplete snapshots leave the ordinary routes intact.
  }
  return [];
}
