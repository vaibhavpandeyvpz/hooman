import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { PendingEdits } from "../src/desktop/main/pending-edits.js";
import { NdjsonRpcConnection } from "../src/desktop/acp-client/transport.js";
import {
  appReducer,
  INITIAL_APP_STATE,
} from "../src/desktop/renderer/store.js";
import {
  applySessionUpdate,
  EMPTY_TRANSCRIPT,
  selectPendingEdits,
  type SessionUpdate,
} from "../src/desktop/shared/session-reducer.js";

test("Undo follows recorded agent edits and preserves intervening user edits", async (context) => {
  const root = await realpath(
    await mkdtemp(path.join(tmpdir(), "hooman edits ")),
  );
  context.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "project");
  await mkdir(cwd);
  const target = path.join(cwd, "document.txt");
  const edits = new PendingEdits();
  let state = appReducer(INITIAL_APP_STATE, {
    type: "session-added",
    session: { projectId: "project", sessionId: "session", title: "New chat" },
  });
  let id = 0;
  const track = (file: string, oldText: string | null, newText: string) => {
    const update: SessionUpdate = {
      sessionUpdate: "tool_call_update",
      status: "completed",
      toolCallId: String(++id),
      content: [{ type: "diff", path: file, oldText, newText }],
    };
    edits.track(update);
    state = appReducer(state, {
      type: "session-update",
      sessionId: "session",
      update,
    });
  };
  const pending = () => selectPendingEdits(state.transcripts.session!)[0];
  await writeFile(target, "second");
  await assert.rejects(edits.resolve(cwd, target, "undo"), /no longer pending/);
  track(target, "original", "first");
  track(target, "first", "second");
  assert.equal(pending()?.oldText, "original");
  await writeFile(target, "mine");
  await assert.rejects(edits.resolve(cwd, target, "undo"), /file changed/);
  assert.equal(await readFile(target, "utf8"), "mine");
  track(target, "mine", "third");
  assert.equal(pending()?.oldText, "mine");
  await writeFile(target, "third");
  await edits.resolve(cwd, target, "undo");
  assert.equal(await readFile(target, "utf8"), "mine");
  const outside = path.join(root, "outside.txt");
  await writeFile(outside, "keep");
  track(outside, null, "keep");
  await assert.rejects(edits.resolve(cwd, outside, "undo"), /in this project/);
  assert.equal(await readFile(outside, "utf8"), "keep");
  const created = path.join(cwd, "created.txt");
  await writeFile(created, "new");
  track(created, null, "new");
  await edits.resolve(cwd, created, "undo");
  await assert.rejects(readFile(created), { code: "ENOENT" });
});

test("ACP cancellation dismisses only the corresponding pending approval", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const signals: AbortSignal[] = [];
  const connection = new NdjsonRpcConnection(
    input,
    output,
    async (_method, _params, signal) => {
      signals.push(signal);
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    },
  );
  for (const id of [0, 1])
    input.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "session/request_permission",
        params: {},
      }) + "\n",
    );
  input.write(
    JSON.stringify({
      jsonrpc: "2.0",
      method: "$/cancel_request",
      params: { requestId: 0 },
    }) + "\n",
  );
  assert.deepEqual(
    signals.map((signal) => signal.aborted),
    [true, false],
  );
  connection.dispose();
  assert.ok(signals[1]?.aborted);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(output.readableLength, 0);
  input.end();
  output.end();
});

test("Session titles update live and closing a session discards late messages", () => {
  let state = appReducer(INITIAL_APP_STATE, {
    type: "session-added",
    session: { projectId: "p", sessionId: "s", title: "New chat" },
  });
  state = appReducer(state, {
    type: "session-update",
    sessionId: "s",
    update: { sessionUpdate: "session_info_update", title: "Updated" },
  });
  assert.equal(state.sessions[0]?.title, "Updated");
  state = appReducer(state, { type: "session-removed", sessionId: "s" });
  const late = appReducer(state, {
    type: "session-update",
    sessionId: "s",
    update: {
      sessionUpdate: "agent_message_chunk",
      messageId: "m",
      content: { type: "text", text: "late" },
    },
  });
  assert.deepEqual(late.transcripts, {});
});

test("Replaying a media message shows file labels without embedding bytes", () => {
  const state = applySessionUpdate(EMPTY_TRANSCRIPT, {
    sessionUpdate: "user_message_chunk",
    messageId: "one",
    content: {
      type: "resource",
      resource: { uri: "attachment:///project%20notes.txt", blob: "sensitive" },
    },
  });
  const { items } = applySessionUpdate(state, {
    sessionUpdate: "user_message_chunk",
    messageId: "one",
    content: { type: "text", text: "Read this" },
  });
  assert.deepEqual(items, [
    {
      kind: "message",
      id: "one",
      role: "user",
      text: "\n[attachment] project notes.txt\nRead this",
    },
  ]);
});
