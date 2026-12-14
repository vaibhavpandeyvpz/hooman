import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROMPT_TIMEOUT_MS,
  waitForInput,
} from "../src/core/approvals/prompt-deadline.js";
import { ChatQuestionController } from "../src/chat/questions.js";
import { ChatApprovalController } from "../src/chat/approvals.js";

for (const [kind, duration] of Object.entries(PROMPT_TIMEOUT_MS)) {
  test(`${kind}: expiry dismisses even an unresponsive backend`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const reply = Promise.withResolvers<string>();
    let signal!: AbortSignal;
    const result = waitForInput(
      duration,
      undefined,
      "dismissed",
      (deadline) => {
        signal = deadline.signal;
        assert.equal(deadline.expiresAt, Date.now() + duration);
        return reply.promise;
      },
    );
    t.mock.timers.tick(duration - 1);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(signal.aborted, true);
    reply.resolve("allow");
    assert.equal(await result, "dismissed");
  });
}

test("an expired queued mode switch cannot dismiss the visible approval", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const ui = new ChatApprovalController();
  const request = (name: string, timeout: number) =>
    waitForInput(timeout, undefined, "reject", async (deadline) => {
      const answer = await ui.request(
        { toolName: name, input: {}, inputPreview: "", prompt: "" },
        deadline,
      );
      return answer.decision;
    });
  const first = request("shell", PROMPT_TIMEOUT_MS.permission);
  const second = request("switch_mode", PROMPT_TIMEOUT_MS.switchMode);
  t.mock.timers.tick(15_000);
  assert.equal(await second, "reject");
  assert.equal(ui.pending?.toolName, "shell");
  ui.decide(ui.pending!.id, "allow");
  assert.equal(await first, "allow");
  assert.equal(ui.pending, null);
});

test("a stale decision cannot approve the next card", async () => {
  const ui = new ChatApprovalController();
  const request = {
    toolName: "shell",
    input: {},
    prompt: "",
    inputPreview: "",
  };
  const first = new AbortController();
  const deadline = { signal: first.signal, expiresAt: Date.now() + 30_000 };
  const expired = ui.request(request, deadline);
  const staleId = ui.pending!.id;
  const next = ui.request(request, {
    ...deadline,
    signal: new AbortController().signal,
  });
  first.abort();
  assert.equal((await expired).decision, "reject");
  const nextId = ui.pending!.id;
  ui.decide(staleId, "always");
  assert.equal(ui.pending?.id, nextId);
  ui.decide(nextId, "reject");
  assert.equal((await next).decision, "reject");
});

test("a stale answer or dismissal cannot resolve the next question", async () => {
  const ui = new ChatQuestionController();
  const first = new AbortController();
  const expired = ui.request({
    question: "First",
    options: [],
    signal: first.signal,
  });
  const staleId = ui.pending!.id;
  const next = ui.request({ question: "Second", options: [] });
  first.abort();
  assert.equal((await expired).kind, "dismissed");
  const nextId = ui.pending!.id;
  ui.answer(staleId, "first reply");
  ui.dismiss(staleId);
  assert.equal(ui.pending?.id, nextId);
  ui.answer(nextId, "second reply");
  assert.deepEqual(await next, { kind: "answered", answer: "second reply" });
});
