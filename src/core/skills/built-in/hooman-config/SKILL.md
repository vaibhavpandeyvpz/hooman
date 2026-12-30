---
name: hooman-config
description: Read and update ~/.hooman/config.json and instructions.md. Use when the user asks about the agent's config, custom instructions, agent name, model providers, LLMs/models, voice settings, microphone input, speech recognition, transcription models, voice decisions, text to speech (TTS), ElevenLabs, voice selection, speech speed, speech transport, realtime synthesis, streaming playback, audio-cpp, Cohere Nano, Pocket TTS, API keys, session reasoning effort, CLI thought display, web search settings, tool or prompt toggles, compaction, `hooman daemon` session/mcproxy limits, or first-run setup (`hooman setup`). Not for MCP servers (use hooman-mcp), channel integrations (hooman-channels), or installed skills (hooman-skills).
---

# Agent configuration

Use this skill when the user asks you to inspect, explain, or change the agent's `config.json` or `instructions.md`.

Prefer `${secret:service:name}` in credential fields. Type the reference directly or use **Copy reference** in VS Code. Never use `secret get` to populate config. Verify the destination and preserve existing references. Keep values out of chat, logs, URLs and arguments. Supported fields include provider `apiKey`, `headers` values, `hfToken`, AWS `accessKeyId`, `secretAccessKey` and `sessionToken`, and search `apiKey`.

## Source Of Truth

- The application stores user data under `~/.hooman` unless `HOOMAN_HOME` overrides it.
- Main config: `~/.hooman/config.json`.
- User instructions: `~/.hooman/instructions.md`.
- This skill does not cover `mcp.json`, installed skill directories, or bundled skill files.

## Reference Files

Read these files (next to this SKILL.md) only when the task needs the details they cover:

- `providers.md` — full `providers`/`llms` shapes, all supported provider ids, provider options and session effort, and worked examples. Read it before adding or changing any provider or LLM entry.
- Read [voice.md](voice.md) before changing voice input, speech providers, transport selection, local model downloads, voice decisions, text to speech, readback or window and screen sharing.
- `search.md` — the `search` section shape, supported search providers, and per-provider notes. Read it before enabling or changing web search.

## Effective Runtime View

When `~/.hooman/config.json` is missing, the CLI (`hooman` / `hooman setup`) and
the VS Code chat panel run a first-run **setup** wizard. Choose inference and either **Skip web search** or a search provider.
Skipping writes `search.enabled: false`. Setup configures audio.cpp with Cohere Transcribe 2.0 Nano for transcription and Pocket TTS with Alba for spoken replies. The CLI and VS Code show download progress when you first use voice.
Do not invent a dual llama.cpp+MLX file as "what setup wrote" — setup writes
the chosen inference provider, search preference and local voice defaults.

Use `hooman config` to open the interactive configuration UI (same as chat
`/config`). Pass `hooman config --debug` (or `-d`) to dump the merged runtime
`config.json` for the current working directory (home config plus repo-local
`.hooman/config.json` overlays walked from git root to the current directory)
with credential-like values redacted.

## Read/Write Rules

1. Read the existing JSON first. Preserve user values, comments are not supported, and secrets such as API keys may be present.
2. Make the smallest JSON edit that satisfies the request. Do not rewrite unrelated sections or normalize formatting beyond valid pretty JSON.
3. `name`, `providers`, and `llms` are required. `providers` stores shared credentials/config, and `llms` must be a **non-empty array** of entries that reference provider names (see `providers.md`). `search`, `prompts`, `tools`, `compaction`, `daemon`, and top-level `reasoning` are optional in input, and the configuration loader supplies defaults.
4. Unknown keys are unsupported and may be dropped when the configuration is saved.
5. `tools` only manages built-in runtime toggles exposed in `config.json`.
6. Any change to `config.json` or `instructions.md` requires restarting the agent session before it takes effect. Running `hooman config` or chat `/config` applies this automatically when you return to an interactive session: chat reloads config and re-bootstraps on exit.
7. When editing `providers` or `llms`, preserve unrelated entries and API keys unless the user asks to remove or replace them.

## Full Config Shape

For llama.cpp models, recommend setting `"promptCache": true` in the provider's
`options` to reuse prompts in memory and save local KV snapshots. Mention that
snapshots may contain sensitive prompt data. Omitting this field or setting it
to `false` disables both. For MLX, recommend `"promptCache": {}` for memory reuse.
Use `maxBytes` inside this object to limit retained state. Disk snapshots
are off by default. Explain that they contain sensitive, unencrypted
conversation state before suggesting `"persist": true`.

This example shows the configuration for llama.cpp and DuckDuckGo. Replace `<agent-name>` with the configured name. Preserve the existing name unless the user asks to change it.
The preferred model has `default: true`. Optionally mark one `llms` entry with `goal: true` to judge `/goal` and `--goal` requests. Without that marker the default model judges them. Preserve this selection when changing the default.

```json
{
  "name": "<agent-name>",
  "providers": [
    {
      "name": "llama.cpp",
      "provider": "llama-cpp",
      "options": { "promptCache": true }
    }
  ],
  "llms": [
    {
      "name": "Gemma 4 E2B (llama.cpp)",
      "provider": "llama.cpp",
      "options": {
        "model": "unsloth/gemma-4-E2B-it-GGUF:Q4_K_M",
        "context": 131072
      },
      "metadata": { "name": "unsloth/gemma-4-E2B-it-GGUF:Q4_K_M" },
      "default": true
    },
    {
      "name": "Qwen3.5 2B (llama.cpp)",
      "provider": "llama.cpp",
      "options": {
        "model": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
        "context": 131072
      },
      "metadata": { "name": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M" },
      "default": false
    }
  ],
  "transcriptions": [
    {
      "name": "Cohere Transcribe 2.0 Nano",
      "provider": "audio-cpp",
      "options": {
        "model": "audio-cpp/audio.cpp-gguf/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
        "chunkSeconds": 5,
        "language": "en",
        "device": "best",
        "threads": 4
      },
      "default": true
    }
  ],
  "voice": {
    "tts": {
      "provider": "audio-cpp",
      "model": "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
      "voice": "alba",
      "voiceFile": "embeddings/{voice}.safetensors",
      "device": "best",
      "threads": 4,
      "streaming": true
    }
  },
  "search": {
    "enabled": true,
    "provider": "duckduckgo",
    "brave": {},
    "duckduckgo": {},
    "exa": {},
    "firecrawl": {},
    "litellm": {},
    "serper": {},
    "tavily": {}
  },
  "prompts": {
    "behaviour": true,
    "communication": true,
    "execution": true,
    "guardrails": true
  },
  "tools": {
    "todo": { "enabled": true },
    "fetch": { "enabled": true },
    "filesystem": { "enabled": true },
    "shell": { "enabled": true },
    "sleep": { "enabled": true },
    "subagents": { "enabled": true }
  },
  "compaction": {
    "ratio": 0.75,
    "keep": 5
  },
  "reasoning": "collapsed",
  "daemon": {
    "sessions": {
      "max": 10,
      "timeout": 300000
    },
    "mcproxy": {}
  }
}
```

If config is loaded or scaffolded without going through setup (e.g. Open
Settings before the wizard), the in-memory default still includes **both**
llama.cpp and MLX provider/LLM presets. Prefer reading the user's actual file over assuming either shape.

A minimal config needs `name`, `providers` and `llms`. Voice and transcription defaults apply at runtime even when the file omits those sections.

## Top-Level Options

- `name`: non-empty display name for the agent.
- `providers`: required reusable provider definitions. Each entry has `name`, runtime `provider`, and provider-specific `options`. Voice-only providers are `deepgram`, `elevenlabs` and `typesafe`. Language model providers include `anthropic`, `azure`, `bedrock`, `google`, `groq`, `llama-cpp`, `minimax`, `mlx`, `moonshot`, `ollama`, `openai`, `openrouter`, `xai` — details in `providers.md`.
- `llms`: required non-empty list of named LLM configs. Each entry has `name`, provider reference `provider`, model `options` (`model`, optional `temperature`, optional `topP`, optional `maxTokens`, optional `context` — local llama-cpp/mlx providers only), optional `metadata`, and `default` (mark exactly one entry `true`). Details in `providers.md`.
- `transcriptions` selects speech recognition separately from chat LLMs. The default is `audio-cpp` with the Cohere Transcribe 2.0 Nano GGUF, language `en`, device `best` and four threads.
- `voice.decisions` and `voice.speech` hold named model lists. Read [voice.md](voice.md) before editing them. `voice` controls spoken replies (`readback`, `speechMode`, `tts`), app and title sharing (`foreground`), focused-window images (`screenshot`) and voice decisions (`decision`). Readback, foreground and screenshot default to `true`. `speechMode` defaults to `final`. `tts` defaults to `audio-cpp` with the Pocket TTS GGUF, voice `alba` and `streaming: true`. For OpenAI and Gemini, `voice.tts.transport` defaults to `auto`. Use `speech` for HTTP or `realtime` for WebSockets. Keep streaming independent of transport. Never infer capabilities from model names. Decision routing and control label sharing (`controls`) are off by default. Keep both voice sections in the global config. Project overlays reject them. Use any compatible file from [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or a local path. Preserve user-selected models and voices. See [voice.md](voice.md) for options and examples.
- `search`: optional web search config; defaults to enabled DuckDuckGo (no API key). Details in `search.md`.
- `prompts`: optional built-in static prompt toggles; omitted fields default to `true`. Custom user instructions live in `~/.hooman/instructions.md`.
- `tools`: optional tool toggles and tool-specific settings.
- `compaction`: optional context compaction settings. `ratio` must be `0..1`; `keep` must be a non-negative integer.
- `daemon`: optional `hooman daemon` settings — `sessions.max` (default `10`, positive integer bound on concurrently active ACP sessions), `sessions.timeout` (default `300000` ms idle-close delay before an inactive ACP session closes; `0` disables ordinary idle close), and `mcproxy.port` (fixed port for the daemon's local MCP tool proxy; omitted/absent means an ephemeral port).
- top-level `reasoning`: optional CLI thought display setting. Supported values are `"collapsed"` and `"full"`.

## Prompts

Each prompt toggle (`behaviour`, `communication`, `execution`, `guardrails`) is optional and defaults to `true`. Set one to `false` only when the user explicitly wants to omit that harness section. Coding and software-engineering guidance is not a config toggle; it lives in the built-in **hooman-coding** skill and is loaded when relevant (see the system prompt skills section).

## Tools

Simple toggles. All are enabled by default:

```json
{
  "tools": {
    "todo": { "enabled": true },
    "fetch": { "enabled": true },
    "filesystem": { "enabled": true },
    "shell": { "enabled": true },
    "sleep": { "enabled": true },
    "subagents": { "enabled": true }
  }
}
```

MCP servers and installed skills are not controlled by these toggles; do not inspect or edit them for this skill.

## Instructions

`~/.hooman/instructions.md` contains the user's custom instructions. Read or edit it only when the user asks about custom instructions, persistent guidance, or agent behavior that belongs outside `config.json`. Keep instruction edits focused and preserve existing wording unless the user asks for a rewrite.

## Global reasoning display

```json
{
  "reasoning": "collapsed"
}
```

- `collapsed`: default; show reasoning in collapsed form when available.
- `full`: show the full reasoning stream inline when available.

This setting only changes CLI thought display. Never save effort in a provider, model or conversation. Effort starts off. Use `/effort` in chat, `--effort` at launch or the Reasoning Effort selector in VS Code or ACP for the current session. Title generation is independent of chat effort.

## Compaction

```json
{
  "compaction": {
    "ratio": 0.75,
    "keep": 5
  }
}
```

- `ratio`: context-window utilization (`0` to `1`) at which older history is summarized; e.g. `0.75` summarizes once the context is 75% full.
- `keep`: number of most recent messages always kept verbatim (also used by `/compact`).

## Daemon

```json
{
  "daemon": {
    "sessions": {
      "max": 10,
      "timeout": 300000
    },
    "mcproxy": {
      "port": 4711
    }
  }
}
```

Settings for `hooman daemon`, which multiplexes MCP channel notifications across many ACP sessions over one supervised agent process:

- `sessions.max`: positive integer bound on concurrently active ACP sessions. Defaults to `10`. Idle sessions are evicted least-recently-used first when a new conversation needs a slot and the limit is reached.
- `sessions.timeout`: milliseconds an inactive ACP session stays open before closing. Defaults to `300000` (5 minutes). `0` disables ordinary idle close (pool-pressure eviction still applies when the daemon is at its session limit).
- `mcproxy.port`: fixed port for the daemon's local, loopback-only MCP tool proxy. Omit (or leave the object empty) for an ephemeral port, which is the default.

`--session-idle <seconds>`, `--max-active-sessions <count>`, and `--mcp-proxy-port <port>` on `hooman daemon` override these per run without editing `config.json`.
