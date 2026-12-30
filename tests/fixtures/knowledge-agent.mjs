import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { exec } from "hoomanjs/sdk";
import { projectKnowledgeStore } from "hoomanjs/knowledge";

const dir = process.argv[2],
  cwd = join(dir, "project");
await mkdir(cwd);
const prompt = "Atlas uses Oak. Search for its release channel.";
const snippet = "Atlas uses the Canary channel.";
const subject = { kind: "project", name: "Atlas" };
const chat = [],
  extracts = [],
  searches = [];
const server = createServer(async (req, res) => {
  let data = "";
  for await (const chunk of req) data += chunk;
  if (req.url === "/v1/search/local") {
    searches.push(JSON.parse(data).query);
    res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        results: [
          {
            title: "Release notes",
            url: "https://example.test/release",
            snippet,
          },
        ],
      }),
    );
    return;
  }
  if (req.url !== "/api/chat") {
    res.writeHead(404).end();
    return;
  }
  const body = JSON.parse(data);
  const names = body.tools?.map((t) => t.function.name) ?? [];
  const lastUser =
    body.messages.findLast((m) => m.role === "user")?.content ?? "";
  let call;
  if (names.length === 1 && names[0] === "strands_structured_output") {
    extracts.push(lastUser);
    const target = lastUser.includes(snippet)
      ? "Canary"
      : lastUser.includes(prompt)
        ? "Oak"
        : "Unexpected";
    call = {
      name: names[0],
      arguments: { assertions: [{ subject, predicate: "uses", target }] },
    };
  } else if (names.includes("web_search")) {
    chat.push({ names, messages: body.messages });
    if (
      lastUser.includes(prompt) &&
      !body.messages.some((m) => m.role === "tool")
    )
      call = { name: "web_search", arguments: { query: "Atlas channel" } };
  }
  const part = call
    ? { content: "", tool_calls: [{ function: call }] }
    : { content: "OK" };
  res.writeHead(200, { "Content-Type": "application/x-ndjson" });
  res.write(
    JSON.stringify({
      model: body.model,
      message: { role: "assistant", ...part },
      done: false,
    }) + "\n",
  );
  res.end(
    JSON.stringify({
      model: body.model,
      message: { role: "assistant", content: "" },
      done: true,
      done_reason: "stop",
    }) + "\n",
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      name: "Graph fixture",
      providers: [{ name: "local", provider: "ollama", options: { baseURL } }],
      llms: [
        {
          name: "local",
          provider: "local",
          options: { model: "fixture" },
          metadata: { name: "fixture", context: 32768 },
        },
      ],
      search: {
        enabled: true,
        provider: "litellm",
        litellm: {
          baseURL,
          tool: "local",
          apiKey: "unused-by-loopback-fixture",
        },
      },
    }),
  );
  const store = projectKnowledgeStore(cwd);
  await store.record({
    subject,
    predicate: "uses",
    target: "SeededGraphMarker",
    source: { kind: "file", locator: "notes.md", revision: "abc" },
  });
  const options = {
    cwd,
    mode: "agent",
    approve: (request) => request.toolName === "web_search",
  };
  const { sessionId } = await exec(prompt, options);
  assert.deepEqual(
    chat[0]?.names.filter((n) => n.startsWith("knowledge_")).sort(),
    [
      "knowledge_graph",
      "knowledge_history",
      "knowledge_record",
      "knowledge_review",
      "knowledge_search",
    ],
  );
  assert.match(
    JSON.stringify(chat[0].messages.filter((m) => m.role === "user")),
    /SeededGraphMarker/,
  );
  assert.deepEqual(searches, ["Atlas channel"]);
  assert.ok(extracts.some((x) => x.includes(prompt)));
  assert.ok(extracts.some((x) => x.includes(snippet)));
  for (const [target, kind] of [
    ["Oak", "conversation"],
    ["Canary", "tool"],
  ]) {
    const [fact] = await store.search(target);
    assert.equal(fact?.value, target);
    assert.equal(fact.status, "candidate");
    const source = fact.evidence[0].source;
    assert.equal(source.kind, kind);
    assert.ok(source.locator.includes(sessionId));
  }
  const before = await store.graph("Atlas"),
    count = extracts.length;
  chat.length = 0;
  await exec("Atlas optout check", {
    ...options,
    config: { knowledge: false },
  });
  assert.ok(chat.length);
  assert.ok(
    chat.every((r) => r.names.every((n) => !n.startsWith("knowledge_"))),
  );
  assert.ok(
    chat.every(
      (r) => !JSON.stringify(r.messages).includes("SeededGraphMarker"),
    ),
  );
  assert.equal(extracts.length, count);
  assert.deepEqual(await store.graph("Atlas"), before);
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
