import { createAcpToolApprovalIntervention } from "../src/acp/approvals.js";
import { createDaemonPermissionHandler } from "../src/daemon/approvals.js";
import type {
  AgentContext,
  RequestPermissionRequest,
} from "@agentclientprotocol/sdk";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { setProjectTrust } from "../src/core/utils/project-registry.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    requestChannelPermission: async (_server, request, _timeout, signal) => {
      assert.equal(request.scope, "all calls to demo");
      assert.doesNotMatch(request.preview, /sensitive-value/);
      signals.push(signal);
      return "allow_once";
    },
  });
  const request = {
    toolName: "demo",
    alwaysScope: "all calls to demo",
    input: { password: "sensitive-value" },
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

test("ACP permission content and daemon forwarding use the same scope and masked display", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "hooman-approval-"));
  const old = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(async () => {
    if (old === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = old;
    await rm(home, { recursive: true, force: true });
  });
  const signal = new AbortController().signal;
  let received: RequestPermissionRequest | undefined;
  const client = {
    notify: async () => {},
    request: async (_method: unknown, request: RequestPermissionRequest) => {
      received = request;
      return { outcome: { outcome: "cancelled" } };
    },
  } as unknown as AgentContext;
  const project = await mkdtemp(join(home, "project-"));
  const intervention = createAcpToolApprovalIntervention(client, "test");
  const event = {
    agent: { appState: new Map(), cancelSignal: signal },
    toolUse: {
      name: "shell",
      input: { command: "git status", token: "hidden-value" },
      toolUseId: "call",
    },
  } as unknown as Parameters<typeof intervention.beforeToolCall>[0];
  setProjectTrust(true, project);
  const restricted = createAcpToolApprovalIntervention(
    client,
    "test",
    undefined,
    [],
  );
  await runWithCwd(project, () => restricted.beforeToolCall(event));
  assert.ok(received);
  assert.deepEqual(
    received.options.map((o) => o.kind),
    ["allow_once", "reject_once"],
  );
  assert.equal(received._meta?.["hoomanjs/approval_scope"], undefined);
  assert.match(JSON.stringify(received.toolCall.content), /git status/);
  assert.doesNotMatch(
    JSON.stringify(received.toolCall.content),
    /hidden-value/,
  );
  await runWithCwd(project, () => intervention.beforeToolCall(event));
  assert.ok(received);
  const content = JSON.stringify(received.toolCall.content);
  assert.match(content, /git status \*/);
  assert.doesNotMatch(content, /hidden-value/);
  assert.deepEqual(
    received.options.map((o) => o.kind),
    ["allow_once", "allow_always", "reject_once"],
  );
  let forwarded: { scope: string; preview: string } | undefined;
  const relay = createDaemonPermissionHandler(
    {
      supportsChannelPermission: async () => true,
      requestChannelPermission: async (
        _server: string,
        req: { scope: string; preview: string },
      ) => {
        forwarded = req;
        return "allow_once";
      },
    } as unknown as Parameters<typeof createDaemonPermissionHandler>[0],
    {
      originForAcpSession: () => ({ server: "test" }),
    } as unknown as Parameters<typeof createDaemonPermissionHandler>[1],
  );
  const result = await relay("test", received, signal);
  assert.equal(forwarded?.scope, "shell · git status *");
  assert.doesNotMatch(forwarded!.preview, /hidden-value/);
  assert.deepEqual(result.outcome, {
    outcome: "selected",
    optionId: "allow_once",
  });
});
