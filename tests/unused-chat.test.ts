import assert from "node:assert/strict";
import { test } from "node:test";
import type { TabInfo } from "../src/vscode/src/shared/protocol.js";

test("switching tabs discards only unused chats and releases their webview state", async () => {
  const host = new EventTarget();
  const sent: unknown[] = [];
  Object.assign(globalThis, {
    window: host,
    document: { body: { dataset: {} } },
    acquireVsCodeApi: () => ({
      postMessage: (message: unknown) => sent.push(message),
    }),
  });
  const { state, setComposerText, addDataAttachment } =
    await import("../src/vscode/webview/store.js");
  assert.deepEqual(sent.pop(), { type: "ready" });
  const saved = {
    sessionId: "saved",
    title: "New chat",
    pending: false,
    busy: false,
  };
  const blank = {
    ...saved,
    sessionId: "pending:blank",
    pending: true,
    unused: true,
    loading: true,
  };
  const select = (active: TabInfo, ...others: TabInfo[]) =>
    host.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "tabs",
          tabs: [active, ...others],
          activeSessionId: active.sessionId,
        },
      }),
    );
  select(saved);
  select(blank, saved);
  assert.deepEqual(sent, []);
  select(saved, blank);
  assert.deepEqual(sent.pop(), {
    type: "closeTab",
    sessionId: blank.sessionId,
    ifUnused: true,
  });
  select(saved);
  assert.equal(state.sessions[blank.sessionId], undefined);
  const draft = { ...saved, sessionId: "draft", unused: true };
  select(draft, saved);
  setComposerText("Unsent");
  select(saved, draft);
  select(draft, saved);
  setComposerText("");
  addDataAttachment(draft.sessionId, "file.txt", "text/plain", "YQ==");
  select(saved, draft);
  select(draft, saved);
  select(saved, { ...draft, unused: false, busy: true });
  assert.deepEqual(sent, []);
});
