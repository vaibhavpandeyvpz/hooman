import { createEffect, createSignal, onCleanup } from "solid-js";
import { state } from "../store";
import { onHostMessage, post } from "./vscode-api";

type Batch = Map<string, ((exists: boolean) => void)[]>;
const queued = new Map<string | null, Batch>();
let nextRequestId = 0;

function queueCheck(sessionId: string | null, href: string) {
  let batch = queued.get(sessionId);
  if (!batch) {
    const pending: Batch = new Map();
    batch = pending;
    queued.set(sessionId, pending);
    queueMicrotask(() => {
      queued.delete(sessionId);
      const requestId = nextRequestId++;
      const finish = (hrefs: string[]) => {
        unsubscribe();
        clearTimeout(timer);
        const found = new Set(hrefs);
        for (const [path, callbacks] of pending) {
          for (const resolve of callbacks) resolve(found.has(path));
        }
      };
      const unsubscribe = onHostMessage((msg) => {
        if (msg.type === "fileReferencesChecked" && msg.requestId === requestId)
          finish(msg.hrefs);
      });
      const timer = setTimeout(() => finish([]), 5000);
      post({
        type: "checkFileReferences",
        requestId,
        sessionId,
        hrefs: [...pending.keys()],
      });
    });
  }
  const callbacks = batch.get(href) ?? [];
  batch.set(href, callbacks);
  return new Promise<boolean>((resolve) => callbacks.push(resolve));
}

export function createFileReferenceLink(href: () => string | undefined) {
  const [exists, setExists] = createSignal(false);
  createEffect(() => {
    const path = href();
    if (!path || /^(?:[A-Za-z]:)?[\\/]/.test(path)) {
      setExists(!!path);
      return;
    }
    setExists(false);
    let current = true;
    onCleanup(() => {
      current = false;
    });
    void queueCheck(state.activeSessionId, path).then((found) => {
      if (current) setExists(found);
    });
  });
  return exists;
}
