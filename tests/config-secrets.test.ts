import {
  createTranscription,
  transcriptionProviders,
} from "../src/core/transcription/index.js";
import type { McpTransport } from "../src/core/mcp/types.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { secrets } from "../src/core/secrets/index.js";
import {
  resolveCredentials,
  resolveCredential,
} from "../src/core/secrets/config.js";
import { configuredTransport } from "../src/core/mcp/manager.js";
import { createMcpOAuthService } from "../src/core/mcp/oauth/index.js";
import { probeSearchProvider } from "../src/core/utils/search-probe.js";

const ref = "${secret:demo:key}";
test("credential fields resolve on copies, preserving literals and bytes", async (t) => {
  const get = t.mock.method(secrets, "get", async () => Buffer.from(" token "));
  const fields = {
    apiKey: ref,
    hfToken: ref,
    accessKeyId: ref,
    secretAccessKey: ref,
    sessionToken: ref,
  };
  const options = {
    ...fields,
    headers: { Authorization: "Bearer " + ref, custom: "plain" },
    baseURL: ref,
  };
  const result = await resolveCredentials(options);
  for (const key of Object.keys(fields) as Array<keyof typeof fields>)
    assert.equal(result[key], " token ");
  assert.deepEqual(result.headers, {
    Authorization: "Bearer  token ",
    custom: "plain",
  });
  assert.equal(options.headers.Authorization, "Bearer " + ref);
  assert.equal(result.baseURL, ref);
  assert.equal(get.mock.callCount(), 6);
});
test("no recursive expansion, reserved keys or fallback when missing", async (t) => {
  const get = t.mock.method(secrets, "get", async () => Buffer.from(ref));
  assert.equal(await resolveCredential(ref + ref), ref + ref);
  for (const bad of [
    "${secret:demo:key",
    "${secret:key}",
    "${secret:crypt:encryption_key}",
  ])
    await assert.rejects(resolveCredential(bad));
  assert.equal(get.mock.callCount(), 2);
  get.mock.mockImplementation(async () => undefined);
  await assert.rejects(resolveCredential(ref), /unavailable/);
  get.mock.mockImplementation(async () => {
    throw Error("sensitive detail");
  });
  await assert.rejects(resolveCredential(ref), /Cannot access Hooman secrets/);
});
test("search validation uses the vault and suppresses reflected credentials", async (t) => {
  t.mock.method(secrets, "get", async () => Buffer.from("synthetic"));
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      assert.equal(
        new Headers(init.headers).get("x-subscription-token"),
        "synthetic",
      );
      return new Response("synthetic", { status: 401 });
    },
  );
  await assert.rejects(
    probeSearchProvider({ provider: "brave", apiKey: ref }),
    /^Error: Brave search failed \(401\)$/,
  );
});
test("MCP only reads env and header references at connection, including SSE", async (t) => {
  const get = t.mock.method(secrets, "get", async () => undefined);
  const oauth = createMcpOAuthService();
  const transports: McpTransport[] = [
    { type: "stdio", command: "unused", env: { TOKEN: ref } },
    {
      type: "streamable-http",
      url: "https://example.invalid",
      headers: { Authorization: "Bearer " + ref },
    },
    { type: "sse", url: "https://example.invalid", headers: { Token: ref } },
  ];
  for (const spec of transports) {
    const before = get.mock.callCount();
    const transport = configuredTransport("demo", spec, oauth);
    assert.equal(get.mock.callCount(), before);
    await assert.rejects(transport.start(), /unavailable/);
    await transport.close();
  }
});
test("OAuth resolves client credentials without modifying configuration", async (t) => {
  t.mock.method(secrets, "get", async (_service: string, name: string) =>
    Buffer.from("resolved-" + name),
  );
  const spec = {
    type: "sse",
    url: "https://example.invalid",
    extensions: {
      "com.vaibhavpandey.hooman": {
        oauth: { clientId: "${secret:demo:id}", clientSecret: ref },
      },
    },
  } as const;
  const provider = createMcpOAuthService().getProvider("demo", spec);
  assert.deepEqual(await provider.clientInformation(), {
    client_id: "resolved-id",
    client_secret: "resolved-key",
  });
  assert.equal(
    spec.extensions["com.vaibhavpandey.hooman"].oauth.clientSecret,
    ref,
  );
});

test(
  "stdio child receives resolved env while the config retains its reference",
  { timeout: 8000 },
  async (t) => {
    t.mock.method(secrets, "get", async () => Buffer.from("synthetic"));
    const env = { TEST_TOKEN: ref };
    const transport = configuredTransport(
      "local",
      {
        type: "stdio",
        command: process.execPath,
        args: [
          "-e",
          'process.stdin.once("data",()=>console.log(JSON.stringify({jsonrpc:"2.0",id:1,result:{ok:process.env.TEST_TOKEN==="synthetic"}})))',
        ],
        env,
      },
      createMcpOAuthService(),
    );
    try {
      const response = new Promise<unknown>((resolve, reject) => {
        transport.onmessage = resolve;
        transport.onerror = reject;
      });
      await transport.start();
      await transport.send({ jsonrpc: "2.0", id: 1, method: "ping" });
      assert.deepEqual(await response, {
        jsonrpc: "2.0",
        id: 1,
        result: { ok: true },
      });
      assert.equal(env.TEST_TOKEN, ref);
    } finally {
      await transport.close();
    }
  },
);

test("voice resolves API key references at startup", async (t) => {
  t.mock.method(secrets, "get", async () => Buffer.from("synthetic"));
  t.mock.method(transcriptionProviders, "openai", async () => ({
    async create(options: Record<string, string>) {
      assert.deepEqual(options, { apiKey: "synthetic" });
      return {};
    },
  }));
  for (const options of [{ apiKey: ref }, { apiKey: "synthetic" }] as Record<
    string,
    string
  >[]) {
    const saved = structuredClone(options);
    await createTranscription(
      { provider: "openai", name: "test", kind: "openai", options },
      {
        signal: new AbortController().signal,
        emit() {},
        fail(error) {
          throw error;
        },
      },
    );
    assert.deepEqual(options, saved);
  }
});

test("HTTP MCP sends the resolved authorization header", async (t) => {
  t.mock.method(secrets, "get", async () => Buffer.from("synthetic"));
  let authorization: string | null = null;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      authorization = new Headers(init.headers).get("authorization");
      return new Response(null, { status: 202 });
    },
  );
  const spec = {
    type: "streamable-http",
    url: "https://example.invalid",
    headers: { Authorization: "Bearer " + ref },
  } as const;
  const transport = configuredTransport("test", spec, createMcpOAuthService());
  try {
    await transport.start();
    await transport.send({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    assert.equal(authorization, "Bearer synthetic");
    assert.equal(spec.headers.Authorization, "Bearer " + ref);
  } finally {
    await transport.close();
  }
});
