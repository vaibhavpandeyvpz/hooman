import { createSignal } from "solid-js";
import {
  FileDiff,
  History,
  KeyRound,
  Plug,
  Settings2,
  Sparkles,
  SquarePen,
  FolderPlus,
  PanelLeft,
  PanelRight,
  PencilLine,
  Keyboard,
  Search,
  GitFork,
  ListTree,
  Terminal,
  Globe,
  SquareTerminal,
  MessageSquare,
  X,
  type LucideIcon,
} from "lucide-solid";
import {
  activateTab,
  closeTab,
  forkChatFromPanel,
  openSessionsPanel,
  sessionState,
  state,
} from "../../vscode/webview/store";
import { chooseProject, navigate, newChat, run } from "./controller";
import { toggleBrowser, toggleTerminal, newShell } from "./panes";

export const destinations = [
  ["Skills", "/skills", Sparkles],
  ["MCP servers", "/mcp/global", Plug],
  ["Vault", "/vault", KeyRound],
  ["Settings", "/config/global", Settings2],
] as const;

export const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
export const [palette, setPalette] = createSignal(false);
export const [shortcuts, setShortcuts] = createSignal(false);
export const [folded, setFolded] = createSignal(
  localStorage.getItem("collapsed") === "true",
);
export const [inspector, setInspector] = createSignal<
  "status" | "tasks" | "tools" | "changes"
>();
export const [narrow, setNarrow] = createSignal(false);
export const [searching, setSearching] = createSignal(false);
export function toggleSidebar() {
  setFolded(!folded());
  localStorage.setItem("collapsed", String(folded()));
}

export const themes = ["System", "Light", "Dark"] as const;
export type Theme = (typeof themes)[number];
const system = window.matchMedia("(prefers-color-scheme: light)");
export const [theme, setTheme] = createSignal<Theme>(
  themes.find((t) => t === localStorage.getItem("theme")) ?? "System",
);
function applyTheme() {
  const light = theme() === "System" ? system.matches : theme() === "Light";
  document.body.className = light ? "vscode-light" : "vscode-dark";
  // Switch surface and text colors together, even for controls with hover transitions.
  document.body.classList.add("switching-theme");
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      document.body.classList.remove("switching-theme"),
    ),
  );
}
system.addEventListener("change", applyTheme);
applyTheme();
export function changeTheme(next: Theme) {
  localStorage.setItem("theme", next);
  setTheme(next);
  applyTheme();
}

export function history() {
  run(navigate("/chat"));
  openSessionsPanel();
}
export function focusChat() {
  if (narrow()) setInspector(undefined);
  run(navigate("/chat"));
  queueMicrotask(() =>
    document
      .querySelector<HTMLElement>(
        sessionState().side.open
          ? 'section[aria-label="Side chat transcript"] textarea'
          : '.compose textarea, .compose input[type="password"]',
      )
      ?.focus(),
  );
}
export function showInspector(kind: NonNullable<ReturnType<typeof inspector>>) {
  run(navigate("/chat"));
  setInspector(kind);
}
export const fork = () => {
  run(navigate("/chat"));
  forkChatFromPanel();
};
export const canFork = () =>
  !!state.activeSessionId &&
  !sessionState().busy &&
  sessionState().items.length > 0;
export type Action = {
  label: string;
  icon: LucideIcon;
  run: () => void;
  key?: string;
  detail?: string;
  disabled?: boolean;
};
export function actions(): Action[] {
  return [
    { label: "New chat", icon: SquarePen, run: newChat, key: "N" },
    {
      label: "Open folder…",
      icon: FolderPlus,
      run: () => run(chooseProject()),
      key: "O",
    },
    { label: "History", icon: History, run: history, key: "H" },
    {
      label: "Focus message input",
      icon: PencilLine,
      run: focusChat,
      key: "L",
    },
    { label: "Toggle sidebar", icon: PanelLeft, run: toggleSidebar, key: "B" },
    {
      label: "Toggle browser",
      icon: Globe,
      run: () => {
        focusChat();
        setInspector(undefined);
        toggleBrowser();
      },
      disabled: !state.activeSessionId,
    },
    {
      label: "Toggle terminal",
      icon: SquareTerminal,
      key: "`",
      run: () => {
        run(navigate("/chat"));
        toggleTerminal();
      },
    },
    {
      label: "New terminal",
      icon: SquareTerminal,
      run: () => {
        run(navigate("/chat"));
        newShell();
      },
    },
    {
      label: "Session details",
      icon: PanelRight,
      run: () => showInspector("status"),
      key: "I",
    },
    {
      label: "Tool activity",
      icon: ListTree,
      run: () => showInspector("tools"),
    },
    {
      label: "File changes",
      icon: FileDiff,
      run: () => showInspector("changes"),
    },
    {
      label: "Background jobs",
      icon: Terminal,
      run: () => showInspector("tasks"),
    },
    {
      label: "Fork active chat",
      icon: GitFork,
      run: fork,
      disabled: !canFork(),
    },
    ...destinations.map(([label, path, icon]) => ({
      label,
      icon,
      run: () => run(navigate(path)),
      key: label === "Settings" ? "," : undefined,
    })),
    {
      label: "Keyboard shortcuts",
      icon: Keyboard,
      key: "/",
      run: () => setShortcuts(true),
    },
    {
      label: "Search chats and commands",
      icon: Search,
      key: "K",
      run: () => setPalette(true),
    },
    {
      label:
        state.route === "/chat" && !state.sessionsOpen
          ? "Close tab"
          : "Back to chat",
      icon: X,
      key: "W",
      run: () => {
        if (
          state.activeSessionId &&
          state.route === "/chat" &&
          !state.sessionsOpen
        )
          closeTab(state.activeSessionId);
        else focusChat();
      },
    },
    ...state.tabs.slice(0, 9).map((tab, i) => ({
      label: tab.title,
      icon: MessageSquare,
      key: String(i + 1),
      detail: "Open tab",
      run: () => activateTab(tab.sessionId),
    })),
  ];
}

export function keys(event: KeyboardEvent) {
  if (!event.ctrlKey && !event.metaKey && event.key !== "Escape") return;
  if (
    event.defaultPrevented ||
    event.isComposing ||
    document.querySelector('dialog[open], [role="menu"]')
  )
    return;
  if (
    event.key === "Escape" &&
    inspector() &&
    !state.sessionsOpen &&
    state.route === "/chat"
  ) {
    setInspector(undefined);
    focusChat();
    return;
  }
  if (
    event.ctrlKey &&
    !event.altKey &&
    event.key === "Tab" &&
    state.tabs.length > 1
  ) {
    event.preventDefault();
    const i = state.tabs.findIndex(
      (tab) => tab.sessionId === state.activeSessionId,
    );
    const next =
      (i + (event.shiftKey ? -1 : 1) + state.tabs.length) % state.tabs.length;
    activateTab(state.tabs[next].sessionId);
    return;
  }
  if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey)
    return;
  const command = actions().find(
    (action) => action.key?.toLowerCase() === event.key.toLowerCase(),
  );
  if (command && !command.disabled) {
    event.preventDefault();
    if (event.repeat) return;
    if (
      command.key === "I" &&
      inspector() &&
      state.route === "/chat" &&
      !state.sessionsOpen
    ) {
      setInspector(undefined);
      focusChat();
    } else command.run();
  }
}
