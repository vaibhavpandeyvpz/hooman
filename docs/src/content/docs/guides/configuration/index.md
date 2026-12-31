---
title: Configuration
description: The ~/.hooman layout and config.json shape, with a guide to every configuration area.
---

Hooman stores its data under `~/.hooman/` (or `$HOOMAN_HOME` when set). The main file is `config.json`: a single top-level `name`, plus one section per configuration area, each covered in its own page below.

Use [credential references](/hooman/guides/credentials/#use-secrets-in-configuration) such as `${secret:openai:api-key}` to keep values in the OS credential store. Create the matching entry with `hooman secret create openai:api-key` or use **Copy reference** in VS Code.

## First-run setup

When `~/.hooman/config.json` is missing, the CLI (`hooman` / `hooman setup`) and the VS Code chat panel open a shared **setup** wizard. Choose an inference provider, then select **Skip web search** or configure a search provider. The wizard saves your models and search preference. Choose any compatible voice files from [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or a local path. Setup configures audio.cpp with Cohere Transcribe 2.0 Nano for transcription and Pocket TTS with Alba for spoken replies. The CLI and VS Code show download progress when you first use voice. Use `hooman config`, chat `/config`, or VS Code **Open Settings…** afterward for advanced edits (MCP, skills, prompts, tools, extra models).

**Skip web search** writes `search.enabled: false`. A hand-written config that omits `search` keeps the DuckDuckGo default. Typed chat requires only `name`, `providers` and `llms`. Leave `voice` and `transcriptions` out unless you want to change their defaults.

Choosing [llama.cpp](/hooman/guides/configuration/models/llama-cpp/) or [MLX](/hooman/guides/configuration/models/mlx/) in setup needs no API key. Opening Settings before setup still scaffolds an in-memory default with both local providers — that path is separate from the wizard.

## `name`

A non-empty display name for the agent. It's the only required scalar field — everything else has a default.

```json
{
  "name": "Hooman"
}
```

## Prompt suggestions

In CLI chat, Desktop and VS Code, open **General → Prompt suggestions** in global settings. When a suggestion appears in an empty composer, press **Tab** to edit it, then **Enter** to send. Typing or pressing **Esc** dismisses it.

Set `suggestions` in `~/.hooman/config.json` to choose a mode.

| Mode             | Value      | Background request                                                                                        |
| ---------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| Off              | `"off"`    | None                                                                                                      |
| Simple (default) | `"simple"` | A short request with recent messages and no tools                                                         |
| Full prompt      | `"full"`   | The active conversation, system prompt and tool definitions, preserving the prompt prefix for cache reuse |

Both enabled modes use the active model and may incur charges. Full prompt can cost more when the provider has no cached context. Suggestions cannot run tools and stay out of history until you send them. Queued messages and existing drafts take priority.

## Example with local models

This example follows setup by enabling [llama.cpp prompt caching](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) for both models. Omit `promptCache` or set it to `false` to disable live reuse and local snapshots.

A minimal `config.json` needs `name`, `providers`, and a non-empty `llms` array. This example also shows the optional voice defaults.

```json
{
  "name": "Hooman",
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
      "default": false
    },
    {
      "name": "Qwen3.5 2B (llama.cpp)",
      "provider": "llama.cpp",
      "options": {
        "model": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
        "context": 131072
      },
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
  }
}
```

## Configuration reference

| Section                                                  | Covers                                                                                                                                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Voice chat](/hooman/guides/voice/#global-configuration) | `transcriptions` selects recognition. `voice.decision` enables routing. `voice.tts` selects synthesis and [speech transport](/hooman/guides/voice/#speech-transport). All are global only.           |
| [Models](/hooman/guides/configuration/models/)           | `providers` / `llms` — credentials, model options, and metadata overrides for cost/context tracking.                                                                                                 |
| [Search](/hooman/guides/configuration/search/)           | `search` — enabling `web_search` and picking/configuring a provider.                                                                                                                                 |
| [Prompts](/hooman/guides/configuration/prompts/)         | `prompts` — toggling bundled harness prompt sections.                                                                                                                                                |
| [Tools](/hooman/guides/configuration/tools/)             | `tools` — enabling/disabling built-in tools.                                                                                                                                                         |
| [Compaction](/hooman/guides/configuration/compaction/)   | `compaction` — context-compaction tuning.                                                                                                                                                            |
| [`reasoning`](#global-reasoning-display)                 | thought display in the CLI (`collapsed` or `full`).                                                                                                                                                  |
| [`daemon`](/hooman/guides/mcp/channels/)                 | `daemon` — `sessions.max` (default `10`) and `sessions.timeout` (default `300000` ms) for the ACP session pool, plus `mcproxy.port` (default: ephemeral) for `hooman daemon`'s local MCP tool proxy. |
| [Instructions](#instructions)                            | `instructions.md` — free-form custom instructions, outside `config.json`.                                                                                                                            |

Tool approvals are session-scoped and are **not** persisted in `config.json` — see [Tools](/hooman/guides/tools/#approvals).

## `~/.hooman` layout

| Path               | Purpose                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.json`      | App name, reusable provider configs, model configs, search/prompt/tool flags, compaction, and CLI thought display.                                            |
| `instructions.md`  | System instructions used to build the agent prompt.                                                                                                           |
| `hooks.json`       | [Command hooks](/hooman/guides/configuration/hooks/) in the Agent Plugins format.                                                                             |
| `mcp.json`         | MCP server definitions.                                                                                                                                       |
| `mcp-oauth.json`   | Stored OAuth credentials for remote MCP servers.                                                                                                              |
| `hooman.db`        | Local SQLite database for [password entries](/hooman/guides/credentials/#storage-and-recovery). The OS credential store holds secrets and the encryption key. |
| `skills/`          | Installed [skills](/hooman/guides/skills/) (global catalog; project-local skills may also live under `<cwd>/.hooman/skills`).                                 |
| `bin/`             | Runtime-managed helper binaries (including bootstrapped `rg` for the `grep` tool when system `rg` is unavailable).                                            |
| `cache/`           | Runtime caches used by tools and subsystems.                                                                                                                  |
| `projects.json`    | Registry mapping each project root to its stable UUID and [trust setting](/hooman/guides/configuration/hooks/#trust-a-project).                               |
| `projects/<uuid>/` | Per-project storage, scoped to the project (git root, falling back to cwd) the session runs in.                                                               |

Inside each `projects/<uuid>/` directory:

- `sessions/` — persisted session data (per-session snapshots and the ACP session index at `sessions/acp/sessions.jsonl`)
- `offloaded-content/` — context archive (truncated tool results and summarized history retrievable via `retrieve_context`)
- `memory/` — durable extracted memory store
- `attachments/` — saved attachments (e.g. clipboard images)
- `plans/` — plan-mode markdown documents

`sessions`, `memory`, `attachments`, and `plans` are scoped per project rather than shared globally. On first use in a working directory, Hooman resolves the project root (the nearest git root, falling back to the cwd), mints a UUID for it, and records the mapping in `~/.hooman/projects.json`. Each entry stores `id`. Until you decide, `trusted` is absent. Desktop remembers both grants (`true`) and declines (`false`) across restarts. Project hooks, MCP servers and [saved tool approvals](/hooman/guides/tools/#approvals) in `<project>/.hooman/allowlist.json` require trust. Project `config.json` overlays still load independently.

Hooman enables the Strands `ContextManager` by default with file-backed storage under the project-scoped `~/.hooman/projects/<uuid>/offloaded-content`, so large tool results can be previewed in-context and retrieved later without bloating the active conversation window.

## Global reasoning display

Top-level `reasoning` controls how model thinking is displayed in the CLI when a provider returns reasoning content.

| Value       | Default     | Meaning                                                |
| ----------- | ----------- | ------------------------------------------------------ |
| `collapsed` | `collapsed` | Show reasoning in a collapsed/summary form by default. |
| `full`      |             | Show the full reasoning stream inline when available.  |

Example:

```json
{
  "reasoning": "full"
}
```

[Reasoning effort](/hooman/guides/configuration/models/#reasoning-options) starts off and only applies to the current session. Provider and model options do not accept a reasoning setting.

## Instructions

`~/.hooman/instructions.md` (or `$HOOMAN_HOME/instructions.md`) holds free-form custom instructions, separate from `config.json`. It doesn't exist by default — create it only if you want to add always-on guidance beyond the bundled harness prompts.

### Setting it up

- Create/edit the file directly at `~/.hooman/instructions.md` with any editor.
- Or, from inside a `chat` session, run `/config` and choose the instructions editor: it opens the file in your `$VISUAL`/`$EDITOR` (with a cross-platform fallback when neither is set) and reloads the session on exit.

There's no schema — it's plain Markdown/text, appended verbatim (after light Handlebars rendering, see below).

### How it's used

`instructions.md` is rendered into every system prompt, right after the bundled harness prompt sections ([`prompts.behaviour`/`communication`/`execution`/`guardrails`](/hooman/guides/configuration/prompts/)) and before any `AGENTS.md` / `DESIGN.md` content:

1. Bundled static tool prompts (varies with enabled tools)
2. Bundled harness prompts (whichever `prompts.*` sections are enabled)
3. `instructions.md`, if present
4. `AGENTS.md` content, discovered from the git root down to the current directory
5. `DESIGN.md` content (same walk as `AGENTS.md`, 32k budget, deepest wins) — brand rules for [design mode](/hooman/guides/modes/design/)

Each section is separated by a `---` break. Because the whole template (including your `instructions.md` content) is compiled with Handlebars, you can reference the same variables the built-in prompts use — `{{name}}`, `{{llm.model}}`, `{{environment.timeZone}}`, `{{compaction.ratio}}` — and they're substituted with live values from the current session.

Hooman adds the current local date and time alongside session mode on each new user turn. This keeps the system prompt stable for caching across providers. Use the [`get_current_time` tool](/hooman/guides/tools/#get_current_time--convert_time) when precise timing matters.

`instructions.md` is a single home-level file: unlike `config.json`/`mcp.json`, it has **no** project-local `.hooman/` overlay. For project-specific guidance that should only apply inside a given repo, use an `AGENTS.md` (and optionally `DESIGN.md`) file at the relevant directory instead — see [repo-local overlays](#repo-local-runtime-overlays) below for how the two mechanisms differ.

Any change to `instructions.md` requires restarting the running agent/session before it takes effect; `/config` does this automatically when you exit the editor.

## Repo-local runtime overlays

At runtime, Hooman resolves configuration in this order:

1. `~/.hooman/config.json` and `~/.hooman/mcp.json`
2. `<git-root>/.hooman/config.json` and `<git-root>/.hooman/mcp.json` (if present)
3. matching `.hooman/config.json` and `.hooman/mcp.json` files in nested directories from the git root down to the current working directory

Nearest files win when keys overlap.

For app config (`config.json`):

- plain objects are deep-merged
- scalar values are overridden by the nearest file
- `providers` and `llms` are merged by `name` (nearest entry with the same name replaces inherited entries)
- Keep `voice` and `transcriptions` out of project files. Choose [voice models](/hooman/guides/voice/#voice-settings) in global **Models** settings. Manage playback and window sharing in **Voice**.

For MCP config (`mcp.json`):

- Only [trusted projects](/hooman/guides/configuration/hooks/#trust-a-project) contribute MCP overlays.
- Each file must include the [MCP schema identifier](/hooman/guides/mcp/) and an explicit `type` on each server.
- `mcpServers` is merged by server name (nearest entry with the same name wins)

Notes:

- Runtime overlays apply to `chat`, `exec`, `daemon`, and `acp` bootstraps.
- `hooman config` opens the interactive configuration UI; `hooman config --debug` dumps the merged effective `config.json` shape with credential-like values redacted.
- MCP settings can inspect and edit inactive project servers. The MCP CLI uses the active merged configuration unless you specify a file.
- Keep provider credentials out of version control. Home and project configuration files can contain plaintext values. Saving a [named secret](/hooman/guides/credentials/) does not automatically populate a provider field.
- Skills are additive rather than deep-merged: built-ins, `~/.hooman/skills`, and `<cwd>/.hooman/skills` (when present) are all loaded — see [Skills](/hooman/guides/skills/).

`AGENTS.md` and `DESIGN.md` instruction files are a separate mechanism and are **not** nested under `.hooman/`: they are discovered as bare files walked from the git root down to the current directory (`DESIGN.md` feeds [design mode](/hooman/guides/modes/design/)).

## Ripgrep bootstrap

The built-in `grep` tool resolves its binary in this order:

1. Use system `rg` when available.
2. Else use cached `~/.hooman/bin/rg` (or `rg.exe` on Windows).
3. Else download and checksum-verify a platform-specific ripgrep release into `~/.hooman/bin/`.

First use on a system without `rg` may require network access.
