import assert from "node:assert/strict";
import { test } from "node:test";
import { createChannelPermissionAsk } from "../src/core/approvals/channel-ask.js";
import type { ToolApprovalAsk } from "../src/core/approvals/intervention.js";

test("channel approvals use the turn signal unless a prompt deadline is supplied", async () => {
  const turn = new AbortController();
  const prompt = new AbortController();
  const signals: (AbortSignal | undefined)[] = [];
  const ask: ToolApprovalAsk = createChannelPermissionAsk({
    supportsChannelPermission: async () => true,
    requestChannelPermission: async (_server, _request, _timeout, signal) => {
      signals.push(signal);
      return "allow_once";
    },
  });
  const request = {
    toolName: "demo",
    input: {},
    inputPreview: "{}",
    prompt: "Approve?",
  };
  const event = {
    agent: {
      cancelSignal: turn.signal,
      appState: { get: () => ({ server: "test" }) },
    },
  } as unknown as Parameters<ToolApprovalAsk>[1];
  assert.equal(await ask(request, event), "allow");
  assert.equal(
    await ask(request, event, {
      signal: prompt.signal,
      expiresAt: Date.now() + 30_000,
    }),
    "allow",
  );
  assert.equal(signals[0], turn.signal);
  assert.equal(signals[1], prompt.signal);
});
