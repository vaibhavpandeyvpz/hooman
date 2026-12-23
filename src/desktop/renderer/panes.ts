import { createSignal } from "solid-js";
import { state } from "../../vscode/webview/store";
import type { BrowserPage } from "../shared/ipc-contract";
import { project } from "./controller";

export function chatKey() {
  return project()?.projectId + ":" + state.activeSessionId;
}
const [pages, setPages] = createSignal<Record<string, BrowserPage>>({});
const [visible, setVisible] = createSignal(new Set<string>());
export const browserPage = () => pages()[chatKey()];
export const browserOpen = () => visible().has(chatKey());
export function toggleBrowser(key = chatKey(), show = !browserOpen()) {
  const next = new Set(visible());
  if (show) next.add(key);
  else next.delete(key);
  setVisible(next);
}
export function listenBrowser(onReveal: (key: string) => void) {
  return window.hooman.onBrowser(({ key, page, reveal }) => {
    const next = { ...pages() };
    if (page) next[key] = page;
    else delete next[key];
    setPages(next);
    if (reveal || !page) toggleBrowser(key, !!page);
    if (reveal) onReveal(key);
  });
}

export type Shell = { id: string; projectId: string; number: number };
export const [shells, setShells] = createSignal<Shell[]>([]);
const [selected, setSelected] = createSignal<Record<string, string>>({});
export function selectShell(id: string) {
  const projectId = project()?.projectId;
  if (projectId) setSelected((prev) => ({ ...prev, [projectId]: id }));
}
export const [terminalOpen, setTerminalOpen] = createSignal(false);
export const projectShells = () =>
  shells().filter((s) => s.projectId === project()?.projectId);
export const activeShell = () =>
  projectShells().find((s) => s.id === selected()[s.projectId]) ??
  projectShells().at(-1);
export function newShell() {
  const projectId = project()?.projectId;
  if (!projectId) return;
  const shell = {
    id: crypto.randomUUID(),
    projectId,
    number: (projectShells().at(-1)?.number ?? 0) + 1,
  };
  setShells([...shells(), shell]);
  selectShell(shell.id);
  setTerminalOpen(true);
}
export function toggleTerminal() {
  if (!activeShell()) newShell();
  else setTerminalOpen(!terminalOpen());
}
