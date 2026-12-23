import {
  createEffect,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  ChevronDown,
  Eraser,
  Plus,
  Search,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-solid";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import "@xterm/xterm/css/xterm.css";
import { state } from "../../vscode/webview/store";
import { project, projects, run } from "./controller";
import {
  activeShell,
  newShell,
  projectShells,
  selectShell,
  setShells,
  setTerminalOpen,
  shells,
  terminalOpen,
  type Shell,
} from "./panes";

function ShellView(props: { shell: Shell; active: boolean }) {
  const { id, projectId } = props.shell;
  const term = new Terminal({
    cursorBlink: true,
    scrollback: 10000,
    fontSize: 13,
    fontFamily: '"Cascadia Mono", Consolas, Menlo, monospace',
    linkHandler: { activate: () => {} },
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  const [finding, setFinding] = createSignal(false);
  const [exited, setExited] = createSignal(false);
  let surface!: HTMLDivElement;
  let query!: HTMLInputElement;
  const owner = { id, projectId };
  const focus = () => (finding() ? query.focus() : term.focus());
  function find() {
    setFinding(true);
    query.select();
  }
  function closeSearch() {
    search.clearDecorations();
    term.clearSelection();
    setFinding(false);
    term.focus();
  }
  onMount(() => {
    const appearance = () => {
      const style = getComputedStyle(document.body);
      term.options.theme = {
        background: style.getPropertyValue("--vscode-editor-background").trim(),
        foreground: style.getPropertyValue("--vscode-foreground").trim(),
        cursor: style.getPropertyValue("--vscode-foreground").trim(),
      };
    };
    appearance();
    const theme = new MutationObserver(appearance);
    theme.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    term.loadAddon(fit);
    term.loadAddon(search);
    term.open(surface);
    fit.fit();
    const resize = new ResizeObserver(() => {
      if (surface.clientHeight && surface.clientWidth) fit.fit();
    });
    resize.observe(surface);
    const unsubscribe = window.hooman.onTerminal((event) => {
      if (event.id !== id) return;
      if ("data" in event) {
        term.write(event.data, () =>
          run(
            window.hooman.terminal({
              ...owner,
              type: "ack",
              length: event.data.length,
            }),
          ),
        );
      } else {
        term.writeln("\r\n[Shell exited with code " + event.exitCode + "]");
        setExited(true);
      }
    });
    run(
      window.hooman
        .terminal({ ...owner, type: "start", cols: term.cols, rows: term.rows })
        .catch((reason) => {
          setExited(true);
          term.writeln("Could not start shell. " + String(reason));
        }),
    );
    term.onData((data) =>
      run(window.hooman.terminal({ ...owner, type: "input", data })),
    );
    term.onResize(({ cols, rows }) =>
      run(window.hooman.terminal({ ...owner, type: "resize", cols, rows })),
    );
    term.attachCustomKeyEventHandler((event) => {
      if (!(event.ctrlKey || event.metaKey)) return true;
      const key = event.key.toLowerCase();
      if (key === "`") return false;
      if (key === "f") {
        if (event.type === "keydown") find();
        event.preventDefault();
        return false;
      }
      if (key === "c" && term.hasSelection()) {
        if (event.type === "keydown")
          run(navigator.clipboard.writeText(term.getSelection()));
        event.preventDefault();
        return false;
      }
      if (key === "v" && event.shiftKey) {
        if (event.type === "keydown")
          run(navigator.clipboard.readText().then((text) => term.paste(text)));
        event.preventDefault();
        return false;
      }
      return true;
    });
    onCleanup(() => {
      unsubscribe();
      resize.disconnect();
      theme.disconnect();
      term.dispose();
      run(window.hooman.terminal({ ...owner, type: "kill" }));
    });
  });
  createEffect(() => {
    term.options.disableStdin = exited();
  });
  createEffect(() => {
    if (props.active)
      queueMicrotask(() => {
        if (props.active) focus();
      });
  });
  return (
    <div class="shell-view" style={{ display: props.active ? "flex" : "none" }}>
      <div class="terminal-surface" ref={surface} />
      <div class="terminal-controls flex gap-1">
        <Show when={finding()}>
          <input
            ref={query}
            class="field-control text-xs"
            placeholder="Find in terminal"
            aria-label="Find in terminal"
            onKeyDown={(e) => {
              if (e.key === "Escape") closeSearch();
              if (e.key === "Enter") {
                if (e.shiftKey) search.findPrevious(query.value);
                else search.findNext(query.value);
              }
            }}
          />
        </Show>
        <button
          class="icon"
          title={finding() ? "Close terminal search" : "Find in terminal"}
          onClick={() => (finding() ? closeSearch() : find())}
        >
          <Show when={finding()} fallback={<Search size={14} />}>
            <X size={14} />
          </Show>
        </button>
        <button
          class="icon"
          title="Clear scrollback"
          onClick={() => {
            term.clear();
            term.focus();
          }}
        >
          <Eraser size={14} />
        </button>
      </div>
    </div>
  );
}

export default function TerminalDock() {
  const visible = () =>
    terminalOpen() &&
    activeShell() &&
    state.route === "/chat" &&
    !state.sessionsOpen;
  const [height, setHeight] = createSignal(260);
  const resize = (value: number) =>
    setHeight(Math.max(145, Math.min(value, window.innerHeight - 296)));
  createEffect(() => {
    const open = projects();
    setShells((previous) =>
      previous.filter((shell) =>
        open.some((p) => p.projectId === shell.projectId),
      ),
    );
  });
  function killActive() {
    const current = activeShell();
    setShells(shells().filter((shell) => shell !== current));
    if (!activeShell()) setTerminalOpen(false);
  }
  return (
    <section
      class="terminal-dock"
      aria-label="Project terminal"
      hidden={!visible()}
      style={{ height: height() + "px" }}
      onKeyDown={(e) => {
        if (e.key !== "`") e.stopPropagation();
      }}
    >
      <div
        class="terminal-divider"
        role="separator"
        tabIndex={0}
        aria-label="Resize terminal"
        onPointerDown={(event) =>
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            resize(window.innerHeight - event.clientY);
        }}
        onDblClick={() => setHeight(260)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") resize(height() + 20);
          if (e.key === "ArrowDown") resize(height() - 20);
        }}
      />
      <div class="pane-bar">
        <SquareTerminal size={15} />
        <div class="flex min-w-0 gap-1 overflow-x-auto scroll-thin">
          <For each={projectShells()}>
            {(shell) => (
              <button
                class="btn btn-ghost shrink-0 text-xs"
                title={project()?.cwd}
                aria-pressed={activeShell() === shell}
                onClick={() => selectShell(shell.id)}
              >
                Terminal {shell.number}
              </button>
            )}
          </For>
        </div>
        <button class="icon" title="New terminal" onClick={newShell}>
          <Plus size={15} />
        </button>
        <div class="flex-1" />
        <button class="icon" title="Kill terminal" onClick={killActive}>
          <Trash2 size={14} />
        </button>
        <button
          class="icon"
          title="Hide terminal"
          onClick={() => setTerminalOpen(false)}
        >
          <ChevronDown size={16} />
        </button>
      </div>
      <For each={shells()}>
        {(shell) => (
          <ShellView
            shell={shell}
            active={!!visible() && activeShell() === shell}
          />
        )}
      </For>
    </section>
  );
}
