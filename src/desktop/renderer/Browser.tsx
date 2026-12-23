import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  Maximize2,
  Minimize2,
  RotateCw,
  X,
} from "lucide-solid";
import { state } from "../../vscode/webview/store";
import { project, run, pending, error } from "./controller";
import { browserPage, toggleBrowser } from "./panes";
import type { BrowserRequest } from "../shared/ipc-contract";

export default function Browser(props: { sessionId: string }) {
  const owner = { projectId: project()!.projectId, sessionId: props.sessionId };
  const [expanded, setExpanded] = createSignal(false);
  const [draft, setDraft] = createSignal<string>();
  let surface!: HTMLDivElement;
  let address!: HTMLInputElement;
  function action(type: "back" | "forward" | "reload" | "close") {
    run(window.hooman.browser({ ...owner, type }));
  }
  function navigate() {
    let url = address.value.trim();
    if (!url) return;
    if (!url.includes("://") && !/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(url))
      url =
        (/^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(url)
          ? "http://"
          : "https://") + url;
    run(window.hooman.browser({ ...owner, type: "navigate", url }));
    setDraft(undefined);
    address.blur();
  }
  function layout(
    bounds: Extract<BrowserRequest, { type: "layout" }>["bounds"],
  ) {
    run(window.hooman.browser({ ...owner, type: "layout", bounds }));
  }
  onMount(() => {
    if (!browserPage()) address.focus();
    // Native views sit above HTML. Hide the guest under dialogs and menus,
    // and follow layout changes (including sidebar and terminal resizing).
    let previous = "";
    function sync() {
      const rect = surface.getBoundingClientRect();
      const hidden =
        !browserPage() ||
        browserPage()?.error ||
        state.sessionsOpen ||
        pending() ||
        error() ||
        document.querySelector('dialog[open], [role="menu"]') ||
        rect.width < 1 ||
        rect.height < 1;
      const bounds = hidden
        ? null
        : {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
      const next = JSON.stringify(bounds);
      if (previous !== next) layout(bounds);
      previous = next;
    }
    const resize = new ResizeObserver(sync);
    resize.observe(surface);
    // Ignore streaming transcript and terminal mutations.
    const overlays = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.type === "attributes" ||
            [...record.addedNodes, ...record.removedNodes].some(
              (node) =>
                node instanceof Element &&
                (node.matches('dialog, [role="menu"]') ||
                  node.querySelector('dialog, [role="menu"]')),
            ),
        )
      )
        sync();
    });
    overlays.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    createEffect(() => {
      sync();
    });
    onCleanup(() => {
      overlays.disconnect();
      resize.disconnect();
      layout(null);
    });
  });
  return (
    <section
      class="browser-pane"
      classList={{ expanded: expanded() }}
      aria-label="Browser"
    >
      <form
        class="pane-bar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate();
        }}
      >
        <button
          class="icon"
          type="button"
          title="Back"
          disabled={!browserPage()?.back}
          onClick={() => action("back")}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          class="icon"
          type="button"
          title="Forward"
          disabled={!browserPage()?.forward}
          onClick={() => action("forward")}
        >
          <ArrowRight size={15} />
        </button>
        <button
          class="icon"
          type="button"
          title="Reload page"
          disabled={!browserPage()}
          onClick={() => action("reload")}
        >
          <RotateCw
            classList={{ "animate-spin": browserPage()?.loading }}
            size={14}
          />
        </button>
        <input
          ref={address}
          aria-label="Browser address"
          class="field-control min-w-0 flex-1 text-xs"
          placeholder="Enter a URL or localhost:3000"
          spellcheck={false}
          autocomplete="off"
          value={draft() ?? browserPage()?.url ?? ""}
          onFocus={() => address.select()}
          onInput={() => setDraft(address.value)}
          onBlur={() => setDraft(undefined)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft(undefined);
              address.blur();
            }
          }}
        />
        <button
          class="icon"
          title={expanded() ? "Restore browser" : "Expand browser"}
          type="button"
          onClick={() => setExpanded(!expanded())}
        >
          <Show when={expanded()} fallback={<Maximize2 size={14} />}>
            <Minimize2 size={14} />
          </Show>
        </button>
        <button
          class="icon"
          title="Close browser"
          type="button"
          onClick={() => {
            toggleBrowser();
            action("close");
          }}
        >
          <X size={16} />
        </button>
      </form>
      <div
        ref={surface}
        class="flex min-h-0 flex-1 items-center justify-center"
      >
        <Show when={!browserPage() || browserPage()?.error}>
          <div class="inactive text-xs">
            <Globe size={22} />
            {browserPage()?.error ||
              "Open a website or a local development server"}
          </div>
        </Show>
      </div>
    </section>
  );
}
