import { resolveCredentials } from "../src/core/secrets/config.js";
import assert from "node:assert/strict";
import test from "node:test";
import { GoogleGenAI } from "@google/genai";
import { v2 } from "@google-cloud/speech";
import { create as createModel } from "../src/core/models/google.js";
import { googleClient } from "../src/core/models/google-client.js";
import { NamedProviderConfigSchema } from "../src/core/models/types.js";
import { secrets } from "../src/core/secrets/index.js";
import { runtimeModel } from "../src/core/transcription/credentials.js";
import { createTranscription } from "../src/core/transcription/index.js";
import { newTranscription } from "../src/core/transcription/settings.js";

const adc = {
  auth: "adc",
  project: "test-project",
  location: "global",
} as const;
const model = {
  name: "Live",
  provider: "Google",
  default: false,
  options: { model: "gemini-3.5-transcribe-live" },
};
function provider(options: object) {
  return NamedProviderConfigSchema.parse({
    name: "Google",
    provider: "google",
    options,
  });
}
const context = () => ({
  signal: new AbortController().signal,
  emit: () => {},
  fail: assert.fail,
});

test("Vertex chat and live transcription use the configured ADC project and location", async () => {
  const p = provider(adc);
  const live = runtimeModel(model, { providers: [p] });
  assert.equal(live.kind, "gemini");
  assert.deepEqual(live.options, {
    model: model.options.model,
    language: "",
    ...adc,
  });
  const client = googleClient(adc);
  assert.equal(client.vertexai, true);
  assert.throws(
    () => googleClient({ ...adc, apiKey: "fixture" }),
    /no API key/,
  );
  assert.ok(await createModel(adc, { model: "gemini-3.5-flash" }));
  for (const option of [
    { auth: "adc" },
    { ...adc, apiKey: "fixture" },
    { secret: "gemini:api-key" },
    { ...adc, location: "evil.example/" },
    { apiKey: "fixture", secret: "service:key" },
  ])
    assert.throws(() => provider(option));
});

test("Gemini Developer API resolves the saved key for chat and speech without mutating config", async (t) => {
  const options = { apiKey: "${secret:gemini:api-key}" };
  const p = provider(options);
  let calls = 0;
  t.mock.method(secrets, "get", async (service: string, name: string) => {
    assert.deepEqual([service, name], ["gemini", "api-key"]);
    calls++;
    return Buffer.from("fixture");
  });
  const live = runtimeModel(model, { providers: [p] });
  assert.equal(live.options.apiKey, options.apiKey);
  assert.ok(
    await createModel(await resolveCredentials(options), {
      model: "gemini-3.5-flash",
    }),
  );
  const sdk = new GoogleGenAI({ apiKey: "fixture" });
  t.mock.method(Object.getPrototypeOf(sdk.live), "connect", async () => ({
    close() {},
  }));
  const session = await createTranscription(live, context());
  session.stop();
  assert.equal(calls, 2);
  assert.deepEqual(p.options, options);
  assert.equal(live.options.apiKey, options.apiKey);
});

test(
  "Gemini Live reports a safe error when the socket closes before setupComplete",
  { timeout: 2000 },
  async (t) => {
    const sdk = new GoogleGenAI({ apiKey: "fixture" });
    t.mock.method(
      Object.getPrototypeOf(sdk.live),
      "connect",
      ({ callbacks }: Parameters<typeof sdk.live.connect>[0]) => {
        callbacks.onclose?.({
          reason: "Your prepayment credits are depleted. Private detail.",
        } as CloseEvent);
        return new Promise(() => {});
      },
    );
    await assert.rejects(
      createTranscription(
        runtimeModel(model, { providers: [provider({ apiKey: "fixture" })] }),
        context(),
      ),
      (error: Error) =>
        error.message.includes("credits are depleted") &&
        !error.message.includes("Private"),
    );
  },
);

test("Cloud Speech accepts ADC with no service account file", async (t) => {
  const model = newTranscription("google-cloud");
  model.options.project = "test-project";
  t.mock.method(v2.SpeechClient.prototype, "initialize", async () => ({}));
  t.mock.method(v2.SpeechClient.prototype, "close", async () => {});
  const engine = await createTranscription(model, context());
  engine.stop();
});
