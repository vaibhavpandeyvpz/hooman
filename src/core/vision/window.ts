import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveAgentDesktopExecutable } from "../tools/credentials/backends/desktop.js";

export type WindowInfo = { app: string; title: string; id: string };
export function foreground(data: unknown): WindowInfo | undefined {
  if (!Array.isArray(data)) return;
  const w = data.find(
    (w) => w?.is_focused === true && w.visible !== false && !w.minimized,
  );
  if (!w || typeof w.app_name !== "string" || typeof w.id !== "string") return;
  const title =
    typeof w.title === "string" ? w.title.replace(/[\u0000-\u001f]/g, " ") : "";
  if (
    /password|keychain|vault|bitwarden|keepass|private browsing|incognito|inprivate|one.time.code|secret|token=|https?:|\b\d{5,}\b/i.test(
      w.app_name + " " + title,
    )
  )
    return;
  return {
    app: w.app_name.slice(0, 60),
    title: title.slice(0, 120),
    id: w.id.slice(0, 80),
  };
}
export async function readWindow(signal: AbortSignal) {
  try {
    const exe = await resolveAgentDesktopExecutable();
    if (!exe || signal.aborted) return;
    const { stdout } = await promisify(execFile)(exe, ["list-windows"], {
      signal,
      timeout: 450,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    const response = JSON.parse(stdout);
    return response.ok ? foreground(response.data) : undefined;
  } catch {
    return;
  }
}

// Only retain a stable foreground window across speech onset and endpoint.
export class WindowObservation {
  private initial?: WindowInfo;
  private latest?: WindowInfo;
  private at = 0;
  private version = 0;
  private abort = new AbortController();
  constructor(private read = readWindow) {}
  start(observe?: (w: WindowInfo, signal: AbortSignal) => void) {
    this.stop();
    this.abort = new AbortController();
    const { signal } = this.abort;
    void this.read(signal).then((w) => {
      if (!signal.aborted) {
        this.initial = w;
        if (w) observe?.(w, signal);
      }
    });
  }
  refresh(observe?: (w: WindowInfo, signal: AbortSignal) => void) {
    const version = ++this.version;
    this.latest = undefined;
    const { signal } = this.abort;
    void this.read(signal).then((w) => {
      if (signal.aborted || this.version !== version || !this.initial || !w)
        return;
      if (
        w.id === this.initial.id &&
        w.app === this.initial.app &&
        w.title === this.initial.title
      ) {
        this.latest = w;
        observe?.(w, signal);
        this.at = Date.now();
      }
    });
  }
  take() {
    const w = Date.now() - this.at < 1500 ? this.latest : undefined;
    this.stop();
    return w;
  }
  stop() {
    this.abort.abort();
    this.initial = undefined;
    this.latest = undefined;
  }
}
