import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Config } from "../src/core/config.js";
import { createDecider, parseAnswer } from "../src/core/decisions/index.js";
import {
  decisionModel,
  supportsDecisions,
} from "../src/core/decisions/settings.js";
import { VoiceInteraction } from "../src/core/voice/interaction.js";
import type { VoiceEvent } from "../src/core/voice/types.js";
import { configJsonPath } from "../src/core/utils/paths.js";
import {
  LlmProvider,
  NamedProviderConfigSchema,
} from "../src/core/models/types.js";

test("global decisions reference a supported provider, drop legacy phrases and reject project routing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-decision-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "config.json");
  const config = new Config(file);
  const provider = {
    name: "custom",
    provider: LlmProvider.OpenAI,
    options: { baseURL: "https://example.com/v1" },
  } as const;
  config.update({ providers: [...config.providers, provider] });
  const decision = { provider: "custom", model: "luna" };
  config.update({ voice: { decision } });
  assert.deepEqual(new Config(file).voice.decision, decision);
  assert.throws(
    () =>
      config.update({
        providers: config.providers.filter((p) => p.name !== "custom"),
      }),
    /saved TypeSafe, Google/,
  );
  assert.throws(() =>
    config.update({ voice: { decision: { ...decision, model: " " } } }),
  );
  const overlay = join(dir, "overlay.json");
  writeFileSync(overlay, JSON.stringify({ voice: { decision } }));
  assert.throws(() => new Config(file, { overlayPaths: [overlay] }));
  config.update({ voice: { shortcuts: { cancel: ["stop"] } } as never });
  assert.equal("shortcuts" in new Config(file).voice, false);
  assert.equal(config.voice.decision, undefined);
  assert.equal(decisionModel(provider), "gpt-6-luna");
  for (const baseURL of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com?apiKey=x",
  ])
    assert.equal(
      supportsDecisions({ ...provider, options: { baseURL } }),
      false,
    );
});

test("OpenAI and Gemini use their own typed choice requests and only the confirmed transcript", async (t) => {
  for (const [provider, options, url] of [
    [
      LlmProvider.OpenAI,
      { apiKey: "fixture" },
      "https://api.openai.com/v1/decisions",
    ],
    [
      LlmProvider.OpenAI,
      { apiKey: "fixture", baseURL: "https://example.com/custom/v1/" },
      "https://example.com/custom/v1/decisions",
    ],
    [
      LlmProvider.Google,
      { apiKey: "fixture" },
      "https://generativelanguage.googleapis.com/v1beta/decisions",
    ],
  ] as const) {
    const google = provider === LlmProvider.Google;
    const mock = t.mock.method(
      globalThis,
      "fetch",
      async (input: string | Request, init?: RequestInit) => {
        const request = new Request(input, init);
        assert.equal(request.url, url);
        assert.equal(request.redirect, "error");
        const headers = request.headers;
        assert.equal(
          headers.get(google ? "x-goog-api-key" : "Authorization"),
          google ? "fixture" : "Bearer fixture",
        );
        const body = await request.json();
        assert.equal(body.model, "deployment");
        assert.deepEqual(
          body.input,
          google
            ? [{ type: "text", text: "下一页" }]
            : [
                {
                  role: "user",
                  content: [{ type: "input_text", text: "下一页" }],
                },
              ],
        );
        assert.equal(
          google ? body.questions.route.type : body.questions[0].type,
          "choice",
        );
        const answer = {
          name: "route",
          type: "choice",
          choice: "scrollDown",
          confidence: 0.98,
        };
        return Response.json({
          answers: google ? { route: answer } : [answer],
        });
      },
    );
    const run = createDecider({ provider: "test", model: "deployment" }, [
      NamedProviderConfigSchema.parse({ name: "test", provider, options }),
    ]);
    assert.equal(
      await run("下一页", new AbortController().signal),
      "scrollDown",
    );
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});
test("rejects invented tools, refusals and invalid confidence; uncertain decisions defer to chat", () => {
  for (const answer of [
    null,
    {},
    { choice: "shell", confidence: 1 },
    { choice: "constructor", confidence: 1 },
    ...[NaN, Infinity, 1.1, -0.1, undefined, "1"].map((confidence) => ({
      choice: "cancel",
      confidence,
    })),
  ])
    assert.throws(() => parseAnswer(answer));
  assert.equal(
    parseAnswer({ choice: "scrollDown", confidence: 0.42 }),
    "agent",
  );
  assert.equal(
    parseAnswer({ choice: "scrollDown", confidence: 0.7 }, 0.9),
    "agent",
  );
});
test("errors fall through once without leaking provider errors, and only stop invalidates late decisions", async () => {
  const events: VoiceEvent[] = [];
  const v = new VoiceInteraction({}, (e) => events.push(e), {
    decide: async (text) => {
      if (text === "broken") throw Error("sensitive provider message");
      return new Promise<"off">((resolve) =>
        setImmediate(() => resolve("off")),
      );
    },
  });
  await v.event({ type: "final", text: "broken" });
  assert.deepEqual(
    events.filter((e) => e.type === "final"),
    [{ type: "final", text: "broken" }],
  );
  assert.doesNotMatch(JSON.stringify(events), /sensitive/);
  for (const stop of [false, true]) {
    const pending = v.event({ type: "final", text: "late" });
    if (stop) v.stop();
    else v.event({ type: "speech", text: "" });
    await pending;
  }
  assert.deepEqual(
    events.filter((e) => e.type === "final").map((e) => e.text),
    ["broken", "late"],
  );
});
test("provider errors never include a gateway response or retry through direct OpenAI", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private gateway response", { status: 502 }),
  );
  const run = createDecider({ provider: "test", model: "deployment" }, [
    {
      name: "test",
      provider: LlmProvider.OpenAI,
      options: { baseURL: "https://example.com/v1", apiKey: "fixture" },
    },
  ]);
  await assert.rejects(
    run("private transcript", new AbortController().signal),
    { message: "Decisions HTTP 502" },
  );
  assert.equal(mock.mock.callCount(), 1);
});

test("a stalled credential lookup cannot leave the speech hold pending", async () => {
  const events: VoiceEvent[] = [];
  const v = new VoiceInteraction({}, (e) => events.push(e), {
    decide: () => new Promise(() => {}),
  });
  const keepAlive = setTimeout(() => {}, 4500);
  try {
    await v.event({ type: "final", text: "help" });
    assert.deepEqual(events.at(-1), { type: "final", text: "help" });
  } finally {
    clearTimeout(keepAlive);
  }
});

// Explicitly opt in. Only the fixed test transcripts leave the process. No tools execute.
test(
  "live Decisions API routes multilingual speech and defers complex requests",
  { skip: !process.env.HOOMAN_DECISION_TEST_PROVIDER },
  async () => {
    const config = new Config(configJsonPath());
    const provider = process.env.HOOMAN_DECISION_TEST_PROVIDER!;
    const saved = config.providers.find((p) => p.name === provider)!;
    const decide = createDecider(
      {
        provider,
        model: process.env.HOOMAN_DECISION_TEST_MODEL || decisionModel(saved),
      },
      config.providers,
    );
    for (const [text, expected] of [
      ["scroll down", "scrollDown"],
      ["नीचे स्क्रॉल करो", "scrollDown"],
      ["desplázate hacia abajo", "scrollDown"],
      ["打开新标签页", "newTab"],
      ["stop", "cancel"],
      ["Arrête la tâche en cours", "cancel"],
      ["stop listening", "off"],
      ["next tab", "nextTab"],
      ["do not stop", "agent"],
      ["scroll down until you see the pricing section", "agent"],
      ["refresh the page and click save", "agent"],
      ["write the words scroll down", "agent"],
    ]) {
      const start = performance.now();
      const route = await decide(text, AbortSignal.timeout(10000));
      console.log(
        expected,
        route,
        Math.round(performance.now() - start) + "ms",
      );
      assert.equal(route, expected, text);
    }
    const controls = [
      "計算",
      "खोजें",
      "Archivos",
      "Next",
      "Résultats",
      "删除",
    ].map((name, i) => ({
      name,
      role: "button",
      ref: "@stest:e" + i,
      identity: "fixture",
    }));
    for (const [text, expected] of [
      ["計算をクリックして", "計算"],
      ["खोजें पर क्लिक करो", "खोजें"],
      ["Haz clic en Archivos", "Archivos"],
      ["Clique sur Résultats", "Résultats"],
      ["stop", "cancel"],
      ["Do not click Next", "agent"],
      ["点击删除", "agent"],
      ["click Next and then go back", "agent"],
    ]) {
      const decision = await decide(text, AbortSignal.timeout(10000), controls);
      assert.equal(
        typeof decision === "string" ? decision : decision.control.name,
        expected,
        text,
      );
    }
  },
);

test("overlapping decisions deliver confirmed speech and prompt context in order", async () => {
  const first = Promise.withResolvers<"agent">();
  const finals: string[] = [];
  const v = new VoiceInteraction(
    {},
    (e) => {
      if (e.type === "final") finals.push(e.text);
    },
    { decide: async (text) => (text === "first" ? first.promise : "agent") },
  );
  v.event({ type: "speech", text: "" });
  const a = v.event({ type: "final", text: "first" });
  v.event({ type: "speech", text: "" });
  const b = v.event({ type: "final", text: "second" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(finals, []);
  first.resolve("agent");
  await Promise.all([a, b]);
  assert.deepEqual(finals, ["first", "second"]);
  for (const text of finals)
    assert.ok(v.prompt(text).text.startsWith(text + "\n"));
  v.stop();
});
