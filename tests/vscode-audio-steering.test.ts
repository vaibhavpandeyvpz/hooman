import assert from "node:assert/strict";
import { test } from "node:test";

test("an audio-only steering echo creates a visible transcript item", async () => {
  const host = new EventTarget();
  Object.assign(globalThis, {
    window: host,
    document: { body: { dataset: {} } },
    acquireVsCodeApi: () => ({ postMessage() {} }),
  });
  const { state } = await import("../src/vscode/webview/store.js");
  host.dispatchEvent(
    new MessageEvent("message", {
      data: {
        type: "update",
        sessionId: "session",
        update: {
          sessionUpdate: "user_message_chunk",
          messageId: "steer",
          _meta: { "hoomanjs/steered": true },
          content: { type: "audio", mimeType: "audio/wav", data: "AA==" },
        },
      },
    }),
  );
  const item = state.sessions.session?.items[0];
  assert.equal(item?.kind, "user");
  assert.equal(item.text, "[Audio attachment: audio/wav]");
});
