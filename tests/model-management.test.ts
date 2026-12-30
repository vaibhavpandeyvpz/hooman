import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Config } from "../src/core/config.js";
import { LlmProvider } from "../src/core/models/types.js";
import { createDecider } from "../src/core/decisions/index.js";
import {
  changeModel,
  draftFields,
  modelChoices,
  modelRows,
  saveModel,
  toggleDecisions,
  type ModelGroup,
} from "../src/core/voice/models.js";
import { runtimeModel } from "../src/core/transcription/credentials.js";
import {
  saveConfigProvider,
  deleteConfigProvider,
  saveConfigLlm,
  defaultConfigScaffold,
  homeConfigPath,
  loadConfigState,
  setDefaultConfigLlm,
} from "../src/vscode/src/settings-document.js";

test("global model lists mark the effective default without promoting project overrides", () => {
  const text = defaultConfigScaffold(true);
  const path = homeConfigPath();
  const { llms } = loadConfigState(path, text);
  assert.equal(llms[0]!.default, true);
  const changed = loadConfigState(
    path,
    setDefaultConfigLlm(text, llms[1]!.name),
  );
  assert.deepEqual(
    changed.llms.filter((m) => m.default).map((m) => m.name),
    [llms[1]!.name],
  );
  assert.equal(
    loadConfigState(join(tmpdir(), "example", ".hooman", "config.json"), text)
      .llms[0]!.default,
    false,
  );
});

test("one connection serves several independently selected models and survives renames", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-models-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "config.json");
  const config = new Config(file);
  config.update({
    providers: [
      ...config.providers,
      {
        name: "Shared",
        provider: LlmProvider.OpenAI,
        options: { apiKey: "fixture", baseURL: "https://example.org/v1" },
      },
      { name: "Routing", provider: "typesafe", options: { apiKey: "fixture" } },
      {
        name: "Deepgram",
        provider: "deepgram",
        options: { apiKey: "fixture" },
      },
      {
        name: "Cloud",
        provider: LlmProvider.Google,
        options: { auth: "adc", project: "demo", location: "global" },
      },
      {
        name: "Reader",
        provider: "elevenlabs",
        options: { apiKey: "fixture" },
      },
    ],
  });
  function add(group: ModelGroup, provider: string, name: string) {
    const choice = modelChoices(group, config).find((c) =>
      c.label.includes(provider),
    )!;
    assert.ok(choice, provider);
    const fields = draftFields(choice.draft);
    assert.ok(
      !fields.some((f) =>
        ["apiKey", "secret", "project", "credentialsFile"].includes(f.key),
      ),
    );
    config.update(saveModel(config, { ...choice.draft, name }));
  }
  add("decisions", "Routing", "Route");
  add("decisions", "Shared", "Other");
  add("speech", "Shared", "Reply");
  add("speech", "Reader", "Read aloud");
  add("transcription", "Shared", "Capture");
  add("transcription", "Deepgram", "Notes");
  add("transcription", "Google Cloud", "Meeting");
  assert.throws(() => add("decisions", "Routing", "Route"), /unique/);
  assert.equal(config.voice.decision, undefined);
  assert.equal(config.voice.tts?.provider, "audio-cpp");
  assert.equal(config.defaultTranscription.provider, "audio-cpp");
  assert.equal(
    config.tryUpdate({
      providers: config.providers.filter((p) => p.name !== "Reader"),
    }).ok,
    false,
  );
  const text = readFileSync(file, "utf8");
  assert.throws(() => deleteConfigProvider(text, "Shared"), /still used/);
  assert.throws(() =>
    saveConfigLlm(text, undefined, {
      name: "Chat",
      provider: "Routing",
      model: "chat",
    }),
  );
  const updated = JSON.parse(
    saveConfigProvider(text, "Shared", "openai", {
      name: "Remote",
      baseURL: "https://example.org/v1",
      apiKey: "fixture",
      headers: JSON.stringify({ "x-endpoint": "fixture" }),
    }),
  );
  assert.doesNotMatch(
    JSON.stringify([updated.voice, updated.transcriptions]),
    /fixture|Shared|baseURL|apiKey/,
  );
  config.update(updated);
  for (const [group, name] of [
    ["speech", "Reply"],
    ["decisions", "Other"],
    ["transcription", "Capture"],
  ] as const) {
    config.update(changeModel(config, group, name, "default"));
    assert.throws(() => changeModel(config, group, name, "remove"), /default/);
    const row = modelRows(group, config).find((r) => r.active)!;
    assert.equal(row.draft.name, name);
    config.update(saveModel(config, { ...row.draft, name: name + " 2" }, name));
    assert.equal(
      modelRows(group, config).find((r) => r.active)?.draft.name,
      name + " 2",
    );
  }
  config.update(toggleDecisions(config, true));
  const saved = new Config(file);
  assert.equal(saved.voice.decision?.provider, "Remote");
  assert.equal(saved.voice.tts?.connection, "Remote");
  assert.deepEqual(runtimeModel(saved.defaultTranscription, saved).headers, {
    "x-endpoint": "fixture",
  });
  assert.equal(
    runtimeModel(saved.defaultTranscription, saved).options.baseURL,
    "https://example.org/v1",
  );
  assert.equal(
    runtimeModel(
      saved.transcriptions.find((m) => m.name === "Notes")!,
      saved,
    ).options.apiKey,
    "fixture",
  );
  assert.equal(
    runtimeModel(
      saved.transcriptions.find((m) => m.name === "Meeting")!,
      saved,
    ).options.project,
    "demo",
  );
  saved.update(changeModel(saved, "decisions", "Route", "remove"));
  saved.update(changeModel(saved, "decisions", "Other 2", "remove"));
  assert.equal(saved.voice.decision, undefined);
  assert.equal(saved.voice.decisionsEnabled, false);
});

test("TypeSafe sends the selected model and transcript and validates the route", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      const request = new Request(input, init);
      assert.equal(request.url, "https://api.typesafe.ai/v1/systemone");
      assert.equal(request.redirect, "error");
      assert.equal(request.headers.get("authorization"), "Bearer fixture");
      const body = await request.json();
      assert.equal(body.model, "jev-latest");
      assert.equal(body.state, "go back");
      assert.equal(body.questions.route.type, "choice");
      assert.ok(body.questions.route.criteria.back);
      return Response.json({
        answers: {
          route: { type: "choice", choice: "back", confidence: 0.99 },
        },
      });
    },
  );
  const run = createDecider({ provider: "Routing", model: "jev-latest" }, [
    { name: "Routing", provider: "typesafe", options: { apiKey: "fixture" } },
  ]);
  assert.equal(await run("go back", new AbortController().signal), "back");
});
