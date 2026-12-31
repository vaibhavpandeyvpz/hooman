import { modelRows } from "../src/core/voice/models.js";
import { VoiceSettings } from "../src/configure/components/VoiceSettings.js";
import { defaultTranscriptions } from "../src/core/transcription/config.js";
import {
  resolveVoiceSettings,
  type VoiceSettings as VoiceOptions,
} from "../src/core/voice/types.js";
import { Config } from "../src/core/config.js";
import { ConfigureApp } from "../src/configure/app.js";
import {
  Config as McpConfig,
  createMcpManager,
} from "../src/core/mcp/index.js";
import { createSkillsRegistry } from "../src/core/skills/index.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import { emptyMcpFile } from "../src/core/mcp/types.js";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmptyChatBanner } from "../src/chat/components/EmptyChatBanner.js";
import { SubagentTranscript } from "../src/chat/components/SubagentTranscript.js";
import { DetailPanel } from "../src/chat/components/DetailPanel.js";
import {
  LiveTranscript,
  scrollbackCount,
} from "../src/chat/components/Transcript.js";
import type { ChatLine } from "../src/chat/types.js";
import { SettingsPath } from "../src/configure/components/Chrome.js";
import {
  Confirmation,
  MenuScreen,
} from "../src/configure/components/MenuScreen.js";
import { Box } from "ink";
import { SlashCommands } from "../src/chat/components/SlashCommands.js";
import { StatusBar } from "../src/chat/components/StatusBar.js";
import { Composer } from "../src/chat/components/Composer.js";
import type { Manager } from "../src/core/mcp/index.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PassThrough } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { createElement as h, type ReactElement } from "react";
import { render } from "ink";
import { OnboardingApp } from "../src/onboarding/app.js";
import { SelectPicker } from "../src/chat/components/SelectPicker.js";
import { ApprovalPrompt } from "../src/chat/components/ApprovalPrompt.js";
import {
  approvalPreview,
  approvalScope,
} from "../src/core/approvals/presentation.js";
import { DaemonDashboardApp } from "../src/daemon/ui/DaemonDashboardApp.js";
import { DaemonDashboardStore } from "../src/daemon/dashboard/store.js";

const noop = () => {};
async function frame(
  element: ReactElement,
  columns: number,
  rows: number,
  keys: (string | RegExp)[] = [],
) {
  const stdout = Object.assign(new PassThrough(), {
    columns,
    rows,
    isTTY: true,
  });
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: noop,
    ref: noop,
    unref: noop,
  });
  let result = "";
  stdout.on("data", (chunk) => {
    const text = stripVTControlCharacters(chunk.toString());
    if (text.trim()) result = text.trimEnd();
  });
  const app = render(element, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    debug: true,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  try {
    await wait(80);
    for (const key of keys) {
      if (key instanceof RegExp) {
        const deadline = Date.now() + 3000;
        while (!key.test(result) && Date.now() < deadline) await wait(20);
        assert.match(result, key);
        continue;
      }
      stdin.write(key);
      await wait(50);
    }
    if (process.env.SHOW_FRAMES) process.stdout.write(result + "\n");
    assert.ok(result && result.split("\n").length <= rows, result);
    return result;
  } finally {
    app.unmount();
    app.cleanup();
    stdin.destroy();
    stdout.destroy();
  }
}

test("setup fits compact and full terminals", async () => {
  for (const [columns, rows] of [
    [48, 16],
    [80, 24],
    [120, 32],
  ] as const) {
    const screen = await frame(
      h(OnboardingApp, { onComplete: noop, onCancel: noop }),
      columns,
      rows,
    );
    assert.match(screen, /Setup 1\/2/);
    assert.match(screen, /Enter Select/);
  }
});

test("filter and select a session beyond the first page", async () => {
  let selection = "";
  const items = Array.from({ length: 30 }, (_, n) => ({
    label: "Session " + n,
    value: String(n),
  }));
  const screen = await frame(
    h(SelectPicker, {
      title: "Sessions",
      items,
      onSelect: (value) => {
        selection = value;
      },
    }),
    48,
    16,
    ["/", "2", "7", "\r"],
  );
  assert.match(screen, /Session 27/);
  assert.equal(selection, "27");
});

test("approval prompts describe the persisted scope and mask credentials", async () => {
  const input = {
    command: "git status && git log -1",
    headers: { Authorization: "Bearer example" },
    password: "private",
  };
  const preview = approvalPreview(input);
  assert.doesNotMatch(preview, /example|private/);
  assert.equal(approvalScope("demo", input), "all calls to demo");
  const renderPrompt = (alwaysScope?: string) =>
    frame(
      h(ApprovalPrompt, {
        request: {
          id: "test",
          toolName: "shell",
          input,
          inputPreview: preview,
          alwaysScope,
          expiresAt: Date.now() + 30000,
        },
        onDecision: noop,
      }),
      48,
      16,
    );
  const once = await renderPrompt();
  assert.match(once, /Allow once/);
  assert.doesNotMatch(once, /Always allow/);
  const screen = await renderPrompt(approvalScope("shell", input));
  assert.match(screen, /Always allow/);
  assert.match(screen, /Allow once/);
  assert.match(screen, /git status \*/);
  assert.match(screen, /git log \*/);
});

test("dashboard selection scrolls and diagnostics have an empty state", async (t) => {
  const store = new DaemonDashboardStore();
  const snapshot = store.snapshot();
  snapshot.inProgress = Array.from({ length: 10 }, (_, n) => ({
    externalKey: String(n),
    title: "Session " + n,
    status: "in_progress",
    origin: null,
    createdAt: snapshot.now,
    lastActiveAt: snapshot.now,
    queueDepth: 0,
    usage: {
      inputTokens: 500,
      outputTokens: 60,
      costUsd: 0.125,
      contextUsed: 650,
      contextSize: 1000,
    },
  }));
  t.mock.method(store, "snapshot", () => snapshot);
  const screen = await frame(
    h(DaemonDashboardApp, { store, onQuit: noop }),
    48,
    16,
    ["\x1b[B", "\x1b[B", "\x1b[B", "L"],
  );
  assert.match(screen, /Session 3/);
  assert.match(screen, /No diagnostics yet/);
  const details = await frame(
    h(DaemonDashboardApp, { store, onQuit: noop }),
    48,
    16,
    ["\x1b[B", "\r"],
  );
  assert.match(details, /Session 1/);
  assert.match(details, /Tokens · 500 in/);
  assert.match(details, /Cost · \$0.125/);
  assert.match(details, /Esc Close/);
});

test("chat keeps active warnings and highlighted commands visible at compact widths", async () => {
  const manager = {
    clients: new Map(),
    discoveryStates: () => [],
    onDiscoveryChange: () => noop,
  } as unknown as Manager;
  for (const [columns, rows] of [
    [48, 16],
    [80, 24],
  ] as const) {
    const screen = await frame(
      h(
        Box,
        { flexDirection: "column" },
        h(SlashCommands, {
          items: Array.from({ length: 24 }, (_, n) => ({
            name: "cmd" + n,
            description: "Long description".repeat(6),
          })),
          highlightIndex: 23,
        }),
        h(Composer, {
          input: "/",
          running: true,
          disabled: false,
          hint: "Enter Queue · Esc Cancel",
          onChange: noop,
          onSubmit: noop,
        }),
        h(StatusBar, {
          manager,
          voiceActive: true,
          details: false,
          mcpNeedsAttention: true,
          sessionMode: "agent",
          yoloOn: true,
          currentModel: "Very long model label".repeat(5),
          running: true,
          elapsedLabel: "03:26",
          totalTools: 40,
          skillsFound: 20,
          usage: {
            totalTokens: 500,
            inputTokens: 300,
            outputTokens: 200,
            latencyMs: 100,
          },
          contextUsage: { used: 970, size: 1000 },
          costUsd: 0.23,
        }),
      ),
      columns,
      rows,
    );
    assert.ok(screen.split("\n").length <= rows - 4, screen);
    assert.match(screen, /cmd23/);
    assert.match(screen, /YOLO.*Mic.*MCP!.*97%.*03:26/);
  }
});

test("configuration toggles save the highlighted row with Space", async () => {
  let saved = "";
  const items = Array.from({ length: 10 }, (_, index) => ({
    key: String(index),
    checked: index % 2 === 0,
    label: "Feature " + index,
    value: () => {
      saved = String(index);
    },
  }));
  const screen = await frame(
    h(MenuScreen, { title: "Tools", description: "Choose tools", items }),
    48,
    16,
    ["j", " "],
  );
  assert.equal(saved, "1");
  assert.match(screen, /❯ Feature 1 +○ Off/);
  assert.match(screen, /Space Toggle/);
});

test("setup filters providers by name", async () => {
  const screen = await frame(
    h(OnboardingApp, { onComplete: noop, onCancel: noop }),
    48,
    16,
    ["/", "o", "p", "e", "n", "a", "i"],
  );
  assert.match(screen, /Filter › openai/);
  assert.match(screen, /OpenAI/);
  assert.doesNotMatch(screen, /Anthropic/);
});
test("subagent transcript follows live Markdown and stops only the selected run", async () => {
  const stopped: string[] = [];
  const runs = ["Review", "Research"].map((name) => ({
    name,
    id: name,
    kind: name,
    toolUseId: name,
    query: "Check the changes",
    status: "running" as const,
    startedAt: Date.now(),
    thinkingTokens: 0,
    truncated: false,
    entries: [
      {
        type: "output" as const,
        id: 1,
        at: Date.now(),
        text: "line\n\n".repeat(14) + "**latest**",
      },
    ],
  }));
  const screen = await frame(
    h(SubagentTranscript, {
      runs,
      onStop: (id) => stopped.push(id),
      onClose: noop,
    }),
    78,
    17,
    ["\x1b[C", "s"],
  );
  assert.match(screen, /2\/2 · Research/);
  assert.match(screen, /latest/);
  assert.doesNotMatch(screen, /\*\*latest\*\*/);
  assert.match(screen, /s Stop/);
  assert.deepEqual(stopped, ["Research"]);
});

test("detail panel pages through long results and cycles calls", async () => {
  const screen = await frame(
    h(DetailPanel, {
      pages: [
        { title: "Recent", body: "first" },
        { title: "Older", body: "line\n".repeat(10) + "end" },
      ],
      onClose: noop,
    }),
    48,
    16,
    ["\x1b[C", "\x1b[6~"],
  );
  assert.match(screen, /2\/2 · Older/);
  assert.match(screen, /end/);
});

test("confirmations show their path and keep the safe choice first", async () => {
  let action = "";
  const dialog = h(
    SettingsPath.Provider,
    { value: "Settings › Models" },
    h(Confirmation, {
      title: "Delete LLM?",
      description: "Remove the saved model?",
      cancelLabel: "Keep LLM",
      confirmLabel: "Remove LLM",
      onCancel: () => {
        action = "keep";
      },
      onConfirm: () => {
        action = "remove";
      },
    }),
  );
  const screen = await frame(dialog, 48, 16, ["\r"]);
  assert.match(screen, /Settings › Models › Delete LLM/);
  assert.equal(action, "keep");
  await frame(dialog, 48, 16, ["\x1b[B", "\r"]);
  assert.equal(action, "remove");
});
test("Ctrl+O expands and collapses recent results inline without leaking credential fields", async () => {
  const tool: ChatLine = {
    id: "1",
    role: "tool",
    done: true,
    phase: "done",
    toolName: "lookup",
    content: '{"token":"secret-value"}',
    resultContent: "found a match",
    startedAt: 10,
    finishedAt: 1510,
  };
  const element = h(LiveTranscript, { lines: [tool] });
  const open = await frame(element, 48, 16, ["\x0f"]);
  assert.match(open, /found a match/);
  assert.match(open, /REDACTED/);
  assert.match(open, /1.5s/);
  assert.doesNotMatch(open, /secret-value/);
  assert.doesNotMatch(
    await frame(element, 48, 16, ["\x0f", "\x0f"]),
    /found a match/,
  );
  assert.equal(scrollbackCount([tool]), 0);
  const user: ChatLine = { id: "u", role: "user", done: true, content: "next" };
  assert.equal(scrollbackCount([tool, user]), 2);
  assert.equal(scrollbackCount([{ ...tool, done: false }, tool]), 0);
  assert.equal(scrollbackCount(Array(8).fill(tool)), 3);
});

test("clearing a skill description filter keeps the selected shortcut target", async () => {
  let target = "";
  const items = [
    { label: "Search catalog", value: noop },
    { label: "Review", detail: "Inspect patches", value: noop },
  ];
  await frame(
    h(MenuScreen, {
      title: "Skills",
      filterable: true,
      items,
      onShortcut: (key, item) => {
        target = key + " " + item?.label;
      },
    }),
    48,
    16,
    ["/", "p", "a", "t", "c", "h", "\x15", "d"],
  );
  assert.equal(target, "d Review");
});

test("welcome keeps the model and shortcuts visible without filling tall terminals", async () => {
  for (const [cols, rows] of [
    [48, 16],
    [94, 30],
    [120, 45],
  ] as const) {
    const screen = await frame(
      h(EmptyChatBanner, { model: "Demo model" }),
      cols,
      rows,
    );
    assert.match(screen, /Demo model/);
    assert.match(screen, /\/sessions/);
    assert.ok(screen.split("\n").length < 16);
  }
});
test("settings headings do not take focus and summaries remain searchable", async () => {
  let choice = "";
  const items = ["General", "Instructions", "Models", "Voice"].map(
    (label, i) => ({
      label,
      summary: i === 3 ? "Cohere" : "Default",
      section: i < 2 ? "Preferences" : "AI and voice",
      value: () => {
        choice = label;
      },
    }),
  );
  const menu = h(MenuScreen, { title: "Settings", items, filterable: true });
  const full = await frame(menu, 86, 26, ["\x1b[B", "\x1b[B", "\r"]);
  assert.match(full, /Preferences/);
  assert.equal(choice, "Models");
  const filtered = await frame(menu, 44, 12, ["/", "c", "o", "h", "\r"]);
  assert.match(filtered, /Cohere/);
  assert.equal(choice, "Voice");
});
test("compact tool headings keep durations visible and avoid repeated hints", async () => {
  const lines: ChatLine[] = ["first", "second"].map((id) => ({
    id,
    role: "tool",
    toolName: "shell",
    content: JSON.stringify({
      command: "run --token hidden " + "a".repeat(100),
    }),
    done: true,
    resultContent: "ok",
    startedAt: 10,
    finishedAt: 1510,
  }));
  const screen = await frame(h(LiveTranscript, { lines }), 48, 16);
  assert.doesNotMatch(screen, /hidden/);
  assert.match(screen, /REDACTED/);
  assert.equal(screen.match(/1\.5s/g)?.length, 2);
  assert.equal(screen.match(/Ctrl\+O/g)?.length, 1);
});

test("voice settings show active options at terminal widths", async () => {
  const transcriptions = defaultTranscriptions();
  const view = (
    page?: import("../src/configure/components/VoiceSettings.js").VoicePage,
    voice: VoiceOptions = {},
    speechField?: string,
  ) =>
    h(VoiceSettings, {
      config: {
        providers: [],
        transcriptions,
        defaultTranscription: transcriptions[0],
        voice: resolveVoiceSettings(voice),
      } as unknown as Config,
      page,
      openPage: noop,
      openProviders: noop,
      voiceDraft:
        page === "speech"
          ? {
              model: modelRows("speech", {
                voice,
                transcriptions,
                providers: [],
              })[0]!.draft,
              choosing: speechField,
            }
          : null,
      setVoiceDraft: noop,
      setPrompt: noop,
      updateConfig: () => true,
      setError: noop,
      onBack: noop,
    });
  for (const page of [
    undefined,
    "transcription",
    "decisions",
    "playback",
    "context",
  ] as const) {
    const compact = await frame(view(page), 48, 16);
    assert.match(compact, /Esc Back/);
  }
  const overview = await frame(view(), 80, 24);
  assert.match(
    await frame(view("transcription"), 80, 24),
    /Cohere Transcribe 2\.0 Nano +\[Default\]/,
  );
  assert.match(overview, /Spoken replies +Final only · audio.cpp/);
  assert.match(overview, /Manage voice models +Models → Voice/);
  assert.match(await frame(view("speech", {}, "device"), 60, 15), /CUDA/);
  const audio = await frame(view("speech"), 100, 32);
  assert.match(audio, /PocketTTS-GGUF|pocket-tts-english/);
  assert.match(audio, /Add voice model/);
  assert.match(audio, /alba/);
  assert.match(audio, /▸ Advanced options/);
  assert.doesNotMatch(audio, /CPU threads/);
  const expanded = await frame(view("speech"), 100, 32, [
    "/",
    "Advanced options",
    "\r",
    /▾ Advanced options/,
  ]);
  assert.match(expanded, /CPU threads/);
  const filtered = await frame(view("speech"), 60, 16, [
    "/",
    "CPU threads",
    "\u0015",
  ]);
  assert.match(filtered, /❯ CPU threads/);
  const native = await frame(
    view("speech", { tts: { provider: "native", streaming: true } }),
    80,
    24,
  );
  assert.doesNotMatch(native, /Stream speech audio/);
  assert.match(native, /Speed/);
  assert.doesNotMatch(
    await frame(view("playback", { readback: false }), 80, 24),
    /Speed/,
  );
  const cloud = await frame(
    view("speech", { tts: { provider: "elevenlabs", streaming: true } }),
    100,
    32,
  );
  assert.match(cloud, /Stream speech audio/);
  assert.match(cloud, /Voice ID/);
  assert.doesNotMatch(cloud, /Speech transport/i);
  const live = await frame(
    view(
      "speech",
      {
        tts: {
          provider: "openai",
          model: "my-alias",
          transport: "realtime",
          streaming: true,
        },
      },
      "transport",
    ),
    100,
    40,
  );
  for (const label of ["Auto", "Speech API", "Realtime"])
    assert.ok(live.includes(label), live);
  assert.doesNotMatch(live, /Speed/);
  const realtime = {
    tts: {
      provider: "openai",
      connection: "Direct",
      streaming: false,
      transport: "realtime",
    },
  } as const;
  const compact = await frame(view("speech", realtime), 48, 16, [
    "/",
    "r",
    "e",
    "a",
    "l",
  ]);
  assert.match(compact, /Speech transport · Realtime/);
  assert.match(compact, /live model/);
  assert.match(
    await frame(view(undefined, realtime), 80, 24),
    /Direct · Realtime/,
  );
  assert.match(
    await frame(view("context", { controls: true }), 80, 24),
    /Paused/,
  );
});

test("terminal editor can select and clear a goal judge with the keyboard", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "hooman-goal-ui-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const config = new Config(join(cwd, "config.json"));
  const mcpConfig = new McpConfig(join(cwd, "mcp.json"));
  const skills = createSkillsRegistry(cwd);
  t.mock.method(skills, "list", async () => []);
  const app = h(ConfigureApp, {
    config,
    mcpConfig,
    mcpManager: createMcpManager(mcpConfig),
    skills,
    onExit: noop,
  });
  const toggle = [
    /Settings/,
    "/",
    "Models",
    /❯ Models/,
    "\r",
    /❯ Providers/,
    "j",
    /❯ LLMs\b/,
    "\r",
    /❯ Add LLM/,
    "j",
    /❯ .*\[Default\]/,
    "\r",
    /Edit LLM/,
    "/",
    "Use as goal judge",
    /❯ Use as goal judge/,
    "\u0015",
    /Space Toggle & save/,
    " ",
  ];
  await frame(app, 80, 24, [...toggle, /Use as goal judge.*● On/]);
  assert.equal(config.llms[0]?.goal, true);
  await frame(app, 80, 24, [...toggle, /Use as goal judge.*○ Off/]);
  assert.equal(config.llms[0]?.goal, undefined);
});

test("terminal editor shows inactive project MCP servers only on inspection", async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "hooman-trust-ui-")));
  const old = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = join(cwd, "home");
  t.after(() => {
    if (old === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = old;
    rmSync(cwd, { recursive: true, force: true });
  });
  await runWithCwd(cwd, async () => {
    mkdirSync(join(cwd, ".hooman"));
    writeFileSync(
      join(cwd, ".hooman", "mcp.json"),
      JSON.stringify({
        ...emptyMcpFile(),
        mcpServers: {
          demo: {
            type: "streamable-http",
            url: "https://example.com/servers/with/a/long/path/to/mcp",
          },
        },
      }),
    );
    const config = new Config(join(cwd, "config.json"));
    const mcpConfig = new McpConfig(join(cwd, "mcp.json"));
    const mcpManager = createMcpManager(mcpConfig);
    const skills = createSkillsRegistry(cwd);
    t.mock.method(skills, "list", async () => []);
    const app = h(ConfigureApp, {
      config,
      mcpConfig,
      mcpManager,
      skills,
      onExit: noop,
    });
    const screen = await frame(app, 48, 16, [
      "/",
      "MCP servers",
      "\r",
      /❯ Add stdio server/,
      "j",
      /❯ Add streamable HTTP server/,
      "j",
      /❯ Add SSE server/,
      "j",
      /❯ Edit demo/,
    ]);
    assert.match(screen, /demo • project · inactive/);
    assert.match(screen, /\/trust/);
    assert.doesNotMatch(screen, /Test connection|Sign in/);
    assert.match(screen, /Enter Edit · D Delete/);
  });
});

test("keyboard users can choose provider types and save decision models without enabling routing", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hooman-model-menu-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const config = new Config(join(dir, "config.json"));
  const mcpConfig = new McpConfig(join(dir, "mcp.json"));
  const skills = createSkillsRegistry(dir);
  t.mock.method(skills, "list", async () => []);
  const app = h(ConfigureApp, {
    config,
    mcpConfig,
    mcpManager: createMcpManager(mcpConfig),
    skills,
    onExit: noop,
  });
  await frame(app, 80, 24, [
    /Settings/,
    "/",
    "Spoken replies",
    /❯ Voice/,
    "\r",
    /❯ Spoken replies/,
    "j",
    /❯ Manage voice models/,
    "\r",
    /Settings › Models › Voice/,
    "j",
    /❯ .*\[Default\]/,
    "\r",
    /Models › Voice › Edit voice model/,
    "\u001b",
    /❯ Add model/,
    "\u001b",
    /❯ Providers/,
  ]);
  const models = [/Settings/, "/", "Models", /❯ Models/, "\r", /❯ Providers/];
  await frame(app, 90, 26, [
    ...models,
    "\r",
    /❯ Add provider/,
    "\r",
    /Add a new provider/,
    "j",
    "\r",
    /Choose provider type/,
    "/",
    "TypeSafe",
    /❯ TypeSafe/,
    "\r",
    /Type • TypeSafe/,
  ]);
  config.update({
    providers: [
      ...config.providers,
      { provider: "typesafe", name: "Routing", options: { apiKey: "fixture" } },
    ],
  });
  await frame(app, 90, 26, [
    ...models,
    "j",
    "j",
    /❯ Decisions/,
    "\r",
    /❯ Add model/,
    "\r",
    /Add decision model/,
    "\r",
    /Name/,
    "Commands",
    "\r",
    /Name · Commands/,
    "/",
    "Save model",
    /❯ Save model/,
    "\r",
    /Commands +\[Default\]/,
  ]);
  assert.equal(config.voice.decision, undefined);
  assert.equal(config.voice.decisions?.[0]?.settings.provider, "Routing");
});
