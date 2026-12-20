import assert from "node:assert/strict";
import { test } from "node:test";
import { join, resolve } from "node:path";
import { PROVIDER_FIELD_DEFINITIONS } from "../src/vscode/src/shared/settings.js";
import { scopeForPath } from "../src/vscode/src/settings-paths.js";

test("VS Code provider settings exclude session effort and reasoning controls", () => {
  for (const fields of Object.values(PROVIDER_FIELD_DEFINITIONS)) {
    for (const field of fields)
      assert.doesNotMatch(field.kind, /reasoning|effort/i);
  }
});

test("VS Code distinguishes global settings from projects with similar paths", (t) => {
  const previous = process.env.HOOMAN_HOME;
  t.after(() => {
    if (previous === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = previous;
  });
  const home = resolve("Fixture", ".hooman");
  process.env.HOOMAN_HOME = home;
  const uriPath = process.platform === "win32" ? home.toLowerCase() : home;
  assert.equal(scopeForPath(join(uriPath, "config.json")), "global");
  assert.equal(scopeForPath(join(home + "-other", "config.json")), "project");
  assert.equal(
    scopeForPath(join(home, "repo", ".hooman", "config.json")),
    "project",
  );
});

// Run with --conditions=browser to exercise Solid's reactive store proxies.
test("webview messages support structured cloning", async (t) => {
  const host = new EventTarget();
  const sent: unknown[] = [];
  Object.assign(globalThis, {
    window: host,
    document: { body: { dataset: { route: "/config/config.json" } } },
    acquireVsCodeApi: () => ({
      postMessage(message: unknown) {
        sent.push(structuredClone(message));
      },
    }),
  });
  const { state, sendConfigEditorAction, openAttachment } =
    await import("../src/vscode/webview/store.js");
  await t.test(
    "changing the default transcription preserves nested options",
    () => {
      const models = [
        {
          name: "Local",
          provider: "audio-cpp",
          options: { threads: 2 },
          default: true,
        },
        {
          name: "Notes",
          provider: "openai",
          options: { apiKey: "${secret:openai:api-key}" },
          default: false,
        },
      ];
      host.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "configEditorState",
            state: { transcriptions: models },
          },
        }),
      );
      const entries = state.configEditorView!.transcriptions;
      sendConfigEditorAction({
        type: "saveTranscriptions",
        transcriptions: entries.map((entry) => ({
          ...entry,
          default: entry.name === "Notes",
        })),
      });
      assert.deepEqual(sent.at(-1), {
        type: "configEditorAction",
        action: {
          type: "saveTranscriptions",
          transcriptions: [
            { ...models[0], default: false },
            { ...models[1], default: true },
          ],
        },
      });
      assert.equal(entries[0]?.default, true);
    },
  );
  await t.test(
    "a failed restore survives tab updates until retry",
    async () => {
      const { activeTab, isActiveSessionLoading, retrySession } =
        await import("../src/vscode/webview/store.js");
      const sessionId = "restored";
      const tabs = (loading: boolean, loadError?: string) => {
        host.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "tabs",
              activeSessionId: sessionId,
              tabs: [
                {
                  sessionId,
                  title: "Saved chat",
                  busy: false,
                  pending: false,
                  loading,
                  loadError,
                },
              ],
            },
          }),
        );
      };
      tabs(true);
      assert.equal(isActiveSessionLoading(), true);
      tabs(false, "Invalid configuration");
      tabs(false, "Invalid configuration");
      assert.equal(isActiveSessionLoading(), false);
      assert.equal(activeTab()?.loadError, "Invalid configuration");
      retrySession();
      assert.deepEqual(sent.at(-1), { type: "retrySession", sessionId });
      tabs(true);
      assert.equal(activeTab()?.loadError, undefined);
      assert.equal(isActiveSessionLoading(), true);
      tabs(false);
      assert.equal(isActiveSessionLoading(), false);
    },
  );
  await t.test("opening a selected file range preserves line numbers", () => {
    const attachment = {
      id: "range",
      name: "file.ts",
      kind: "file",
      range: { start: 2, end: 4 },
    };
    host.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "attachments",
          sessionId: "chat",
          attachments: [attachment],
        },
      }),
    );
    openAttachment(state.sessions.chat.attachments[0]);
    assert.deepEqual(sent.at(-1), { type: "openAttachment", attachment });
  });
});

test("MLX cache settings round-trip as nested provider options", async (t) => {
  const { registerHooks } = await import("node:module");
  const hook = registerHooks({
    resolve(id, context, next) {
      if (id === "vscode")
        return {
          shortCircuit: true,
          url: new URL("./fixtures/vscode.cjs", import.meta.url).href,
        };
      return next(id, context);
    },
  });
  t.after(() => hook.deregister());
  const { loadConfigState, saveConfigProvider, defaultConfigScaffold } =
    await import("../src/vscode/src/settings-utils.js");
  const home = JSON.parse(defaultConfigScaffold(true));
  assert.equal(home.transcriptions[0].provider, "audio-cpp");
  assert.equal(
    home.transcriptions[0].options.model,
    "audio-cpp/audio.cpp-gguf/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
  );
  assert.equal(
    home.voice.tts.model,
    "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
  );
  assert.equal(home.voice.tts.voice, "alba");
  assert.deepEqual(JSON.parse(defaultConfigScaffold(false)), {});
  const text = saveConfigProvider('{"providers":[]}', undefined, "mlx", {
    name: "Apple",
    promptCache: "yes",
    promptCacheMaxEntries: "2",
    promptCacheMaxBytes: "0",
    promptCachePersist: "yes",
    promptCacheMinTokens: "128",
    promptCacheTtl: "60",
  });
  const options = JSON.parse(text).providers[0].options;
  assert.deepEqual(options, {
    promptCache: {
      maxEntries: 2,
      maxBytes: 0,
      persist: true,
      minTokens: 128,
      ttl: 60,
    },
  });
  const fields = loadConfigState("/project/config.json", text).providers[0]!
    .fields;
  assert.equal(fields.promptCachePersist, "yes");
  assert.equal(fields.promptCacheMaxBytes, "0");
  const updated = saveConfigProvider(text, "Apple", "mlx", fields);
  assert.deepEqual(JSON.parse(updated).providers[0].options, options);
  const disabled = saveConfigProvider(text, "Apple", "mlx", {
    ...fields,
    promptCache: "no",
  });
  assert.equal(JSON.parse(disabled).providers[0].options.promptCache, false);
  assert.throws(() =>
    saveConfigProvider(text, "Apple", "mlx", {
      ...fields,
      promptCacheMaxBytes: "-1",
    }),
  );
});
