import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { HoomanAcpAgent } from "../src/acp/acp-agent.js";
import { applyCliModelAndEffort } from "../src/cli/agent-options.js";
import { ProviderOptionsSchemas } from "../src/core/models/types.js";
import { SessionConfig } from "../src/core/session-config.js";

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "hooman-effort-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const path = join(home, "config.json");
  const data = {
    name: "Hooman",
    reasoning: "full",
    providers: [{ name: "Local", provider: "llama-cpp", options: {} }],
    llms: ["First", "Second"].map((name, i) => ({
      name,
      provider: "Local",
      options: { model: "test-" + i + ".gguf" },
      default: i === 0,
    })),
  };
  const json = JSON.stringify(data);
  writeFileSync(path, json);
  return { home, path, data, json };
}

test("CLI effort survives reload and model switches but never reaches disk", (t) => {
  const { path, json } = fixture(t);
  const config = new SessionConfig(path);
  assert.equal(config.sessionEffort, undefined);
  applyCliModelAndEffort(config, { effort: "high" });
  config.reload();
  assert.equal(config.sessionEffort, "high");
  assert.equal(readFileSync(path, "utf8"), json);
  applyCliModelAndEffort(config, { model: "Second" });
  assert.equal(config.sessionEffort, "high");
  const fresh = new SessionConfig(path);
  assert.equal(fresh.llm.llmOptions.model, "test-1.gguf");
  assert.equal(fresh.sessionEffort, undefined);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).reasoning, "full");
  assert.doesNotMatch(readFileSync(path, "utf8"), /effort/i);
  applyCliModelAndEffort(config, { effort: "off" });
  assert.equal(config.sessionEffort, undefined);
});

test("provider and model schemas reject saved reasoning", (t) => {
  const { data, path } = fixture(t);
  for (const [id, schema] of Object.entries(ProviderOptionsSchemas)) {
    assert.equal(
      schema.safeParse({ reasoning: { effort: "high" } }).success,
      false,
      id,
    );
  }
  for (const entry of [data.providers[0], data.llms[0]]) {
    const saved = entry.options;
    entry.options = { ...saved, reasoning: { effort: "medium" } };
    writeFileSync(path, JSON.stringify(data));
    assert.throws(() => new SessionConfig(path), /reasoning/);
    entry.options = saved;
  }
});

test("ACP effort belongs to one live session and follows its model selection", async (t) => {
  const { home, path, json } = fixture(t);
  const previous = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  const controller = new AbortController();
  try {
    const agent = new HoomanAcpAgent({ name: "test", version: "0" }, true);
    const connection = {
      client: { notify: async () => {} },
      signal: controller.signal,
    } as unknown as Parameters<typeof agent.onConnect>[0];
    agent.onConnect(connection);
    const open = () => agent.newSession({ cwd: home, mcpServers: [] });
    const first = await open();
    const select = (sessionId: string, configId: string, value: string) =>
      agent.setSessionConfigOption(
        { sessionId, configId, value },
        connection.client,
      );
    const effort = (res: typeof first | Awaited<ReturnType<typeof select>>) =>
      res.configOptions?.find((o) => o.id === "effort")?.currentValue;
    assert.equal(effort(first), "off");
    assert.equal(
      effort(await select(first.sessionId, "effort", "high")),
      "high",
    );
    assert.equal(readFileSync(path, "utf8"), json);
    const second = await open();
    assert.equal(effort(second), "off");
    assert.equal(
      effort(await select(first.sessionId, "model", "Second")),
      "high",
    );
    assert.equal(
      effort(await select(second.sessionId, "model", "Second")),
      "off",
    );
    assert.equal(effort(await select(first.sessionId, "effort", "off")), "off");
    assert.doesNotMatch(readFileSync(path, "utf8"), /effort/i);
    for (const { sessionId } of [first, second])
      await agent.deleteSession({ sessionId });
  } finally {
    controller.abort();
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
  }
});
