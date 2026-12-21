import { unwrap } from "solid-js/store";
import type {
  InboundMessage,
  OutboundMessage,
  WebviewRoute,
} from "../../src/shared/protocol";

interface VsCodeApi {
  postMessage(message: InboundMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

// The standalone Electron renderer hosts the same app in-process.
const vscode =
  typeof acquireVsCodeApi === "function"
    ? acquireVsCodeApi()
    : {
        postMessage(message: InboundMessage) {
          window.dispatchEvent(
            new CustomEvent("hooman:request", { detail: message }),
          );
        },
      };

function isWebviewRoute(value: string | undefined): value is WebviewRoute {
  return (
    value === "/" ||
    value === "/chat" ||
    value === "/vault" ||
    value === "/skills" ||
    !!value?.startsWith("/plans/") ||
    !!value?.startsWith("/config/") ||
    !!value?.startsWith("/mcp/")
  );
}

function readInitialRoute(): WebviewRoute {
  const raw = document.body.dataset.route;
  return isWebviewRoute(raw) ? raw : "/";
}

/** Initial route injected by the host HTML before the webview app boots. */
export const initialRoute = readInitialRoute();

/** Send a typed message to the extension host. */
export function post(message: InboundMessage): void {
  // A shallow spread can leave nested store proxies (model options,
  // shortcut lists, attachment ranges) that structured clone rejects.
  vscode.postMessage(unwrap(message));
}

/** Subscribe to typed messages from the extension host. Returns an unsubscribe function. */
export function onHostMessage(
  handler: (message: OutboundMessage) => void,
): () => void {
  const listener = (event: MessageEvent<OutboundMessage>) =>
    handler(event.data);
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
