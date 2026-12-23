import { randomUUID } from "node:crypto";
import { WebContentsView, type BrowserWindow } from "electron";
import type { BrowserEvent, BrowserRequest } from "../shared/ipc-contract.js";
import { browserUrl } from "./browser-url.js";

type Pane = {
  view: WebContentsView;
  origin?: string;
  navigate: (url: URL) => Promise<void>;
};
const panes = new Map<string, Pane>();

export function closeBrowser(parent: BrowserWindow, key: string) {
  const pane = panes.get(key);
  if (!pane) return;
  panes.delete(key);
  parent.contentView.removeChildView(pane.view);
  pane.view.webContents.close();
  parent.webContents.send("hooman:browser-event", { key });
}

export function closeBrowsers(parent: BrowserWindow) {
  for (const key of panes.keys()) closeBrowser(parent, key);
}

function createPane(parent: BrowserWindow, key: string, origin?: string): Pane {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: "browser-" + randomUUID(),
      disableDialogs: true,
    },
  });
  view.setVisible(false);
  parent.contentView.addChildView(view);
  const contents = view.webContents;
  const history = contents.navigationHistory;
  let error: string | undefined;
  let target = "";
  function update(reveal = false) {
    if (panes.get(key)?.view !== view || contents.isDestroyed()) return;
    const event: BrowserEvent = {
      key,
      reveal,
      page: {
        url: target,
        design: !!origin,
        error,
        loading: contents.isLoadingMainFrame(),
        back: history.canGoBack(),
        forward: history.canGoForward(),
      },
    };
    parent.webContents.send("hooman:browser-event", event);
  }
  contents.session.setPermissionRequestHandler((_wc, _permission, respond) =>
    respond(false),
  );
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.on("will-download", (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const restrict = (event: { url: string; preventDefault(): void }) => {
    try {
      const url = browserUrl(event.url);
      if (!origin || origin === url.origin) return;
    } catch {
      // Ignore unsafe protocols and embedded credentials.
    }
    event.preventDefault();
  };
  contents.on("will-navigate", restrict);
  contents.on("will-redirect", restrict);
  contents.on("did-start-loading", () => {
    error = undefined;
    update();
  });
  contents.on("did-stop-loading", () => update());
  contents.on("did-navigate", (_, url) => {
    target = url;
    update();
  });
  contents.on("did-navigate-in-page", (_, url, main) => {
    if (main) {
      target = url;
      update();
    }
  });
  contents.on("did-fail-load", (_, code, description, url, main) => {
    if (main && code !== -3) {
      target = url || target;
      error = description || "Page failed to load.";
      update();
    }
  });
  contents.on("render-process-gone", () => {
    error = "Page stopped responding. Reload to try again.";
    update();
  });
  const pane: Pane = {
    view,
    origin,
    async navigate(url) {
      target = url.href;
      error = undefined;
      update(true);
      try {
        await contents.loadURL(target);
      } catch (reason) {
        if (
          contents.isDestroyed() ||
          (reason as { code?: string }).code === "ERR_ABORTED"
        )
          return;
        error ??= "Page failed to load.";
        update();
      }
    },
  };
  panes.set(key, pane);
  return pane;
}

export async function showPreview(
  parent: BrowserWindow,
  key: string,
  raw: string,
) {
  const url = browserUrl(raw, true);
  closeBrowser(parent, key);
  await createPane(parent, key, url.origin).navigate(url);
}

export function browserAction(
  parent: BrowserWindow,
  key: string,
  request: BrowserRequest,
) {
  let pane = panes.get(key);
  if (request.type === "navigate") {
    const url = browserUrl(request.url);
    // Explicit address-bar navigation away from a preview starts a fresh
    // browser session. Page-initiated navigation can never lift its lock.
    if (pane?.origin && pane.origin !== url.origin) {
      closeBrowser(parent, key);
      pane = undefined;
    }
    return (pane ?? createPane(parent, key)).navigate(url);
  }
  if (!pane) return;
  const { view } = pane;
  const contents = view.webContents;
  switch (request.type) {
    case "layout": {
      const { bounds } = request;
      if (bounds) {
        const zoom = parent.webContents.getZoomFactor();
        view.setBounds({
          x: Math.round(bounds.x * zoom),
          y: Math.round(bounds.y * zoom),
          width: Math.round(bounds.width * zoom),
          height: Math.round(bounds.height * zoom),
        });
      }
      view.setVisible(!!bounds);
      break;
    }
    case "close":
      closeBrowser(parent, key);
      break;
    case "back":
      contents.navigationHistory.goBack();
      break;
    case "forward":
      contents.navigationHistory.goForward();
      break;
    case "reload":
      contents.reload();
      break;
  }
}
