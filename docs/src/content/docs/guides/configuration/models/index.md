---
title: Models
description: BYOK providers, local llama.cpp & MLX, and custom inference endpoints — shared config shape for the full stack.
---

Use [credential references](/hooman/guides/credentials/#use-secrets-in-configuration) such as `${secret:openai:api-key}` to keep values in the OS credential store. Create the matching entry with `hooman secret create openai:api-key` or use **Copy reference** in VS Code.

Hooman is **bring-your-own-model** by design: local llama.cpp / MLX with no API keys, hosted providers with your keys, or OpenAI-compatible `baseURL`s pointed at private gateways and vLLM clusters. First-run [setup](/hooman/guides/cli/#hooman-setup) (CLI and VS Code) validates one provider and writes its available chat LLMs into `config.json`. That file splits model configuration into reusable `providers` (credentials and provider-level options) and `llms` (named model presets that reference a provider by name). Each provider page below covers its `options` fields, reasoning support, and example configs.

Setup enables prompt caching in provider `options` with `"promptCache": true` for [llama.cpp](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) and `"promptCache": {}` for [MLX](/hooman/guides/configuration/models/mlx/#sessions-and-prompt-caching). MLX saves text snapshots to disk only if you add `"persist": true` inside the cache object. Omitting `promptCache` disables caching for either provider.

## Model management

In Desktop, VS Code or `hooman config`, open **Models → Providers**. Save the credentials, base URL and other options under a reusable name. Select that name in **LLM**, **Decisions**, **Transcription** or **Speech**. Each list has its own default. A provider appears only where its API is supported.

OpenAI and Google can serve all four lists. Bedrock also supports transcription. For [voice models](/hooman/guides/voice/#voice-settings), add TypeSafe (`typesafe`) for decisions, Deepgram (`deepgram`) for transcription or ElevenLabs (`elevenlabs`) for speech. Each accepts an API key or secret reference in `options.apiKey`. Local audio.cpp models and native speech need no credentials.

## Supported providers

| Provider                                                      | Runtime id   |
| ------------------------------------------------------------- | ------------ |
| [Anthropic](/hooman/guides/configuration/models/anthropic/)   | `anthropic`  |
| [Azure](/hooman/guides/configuration/models/azure/)           | `azure`      |
| [Bedrock](/hooman/guides/configuration/models/bedrock/)       | `bedrock`    |
| [Google](/hooman/guides/configuration/models/google/)         | `google`     |
| [Groq](/hooman/guides/configuration/models/groq/)             | `groq`       |
| [llama.cpp](/hooman/guides/configuration/models/llama-cpp/)   | `llama-cpp`  |
| [MiniMax](/hooman/guides/configuration/models/minimax/)       | `minimax`    |
| [MLX](/hooman/guides/configuration/models/mlx/)               | `mlx`        |
| [Moonshot](/hooman/guides/configuration/models/moonshot/)     | `moonshot`   |
| [Ollama](/hooman/guides/configuration/models/ollama/)         | `ollama`     |
| [OpenAI](/hooman/guides/configuration/models/openai/)         | `openai`     |
| [OpenRouter](/hooman/guides/configuration/models/openrouter/) | `openrouter` |
| [xAI](/hooman/guides/configuration/models/xai/)               | `xai`        |

## Shared shape

```json
{
  "name": "MiniMax",
  "provider": "minimax",
  "options": {
    "apiKey": "${secret:minimax:api-key}"
  }
}
```

```json
{
  "name": "MiniMax M3",
  "provider": "MiniMax",
  "options": {
    "model": "MiniMax-M3",
    "temperature": 1,
    "maxTokens": 4096
  },
  "default": true
}
```

Every `llms` entry, regardless of provider, carries the same normalized `options` shape: `model` (required), optional `temperature`, optional `topP`, optional `maxTokens` (Google maps this to the SDK's `maxOutputTokens`), and optional `context` (context size in tokens — only honored by the local [llama.cpp](/hooman/guides/configuration/models/llama-cpp/) and [MLX](/hooman/guides/configuration/models/mlx/) providers, where it overrides the provider-level `context` and feeds the context-usage gauge; other providers ignore it).

## Goal judge

Set `"goal": true` on one entry in `llms`, alongside `"default": true` or on a different model. In **Models**, edit an LLM and turn on **Use as goal judge**. Selecting a judge replaces the previous selection in that file. If no entry is marked, Hooman uses the current default model. If several are marked, the first wins.

Only [goal requests](/hooman/guides/cli/#goals) use the judge. Choose a model that supports structured tool output. Its provider receives the goal and conversation transcript, which can include earlier messages and tool results.

## Reasoning options

Reasoning effort starts **off**. Use `/effort` in chat, the **Reasoning Effort** selector in VS Code or ACP, or `--effort` at launch. Choose `off`, `minimal`, `low`, `medium` or `high`. The choice follows model changes in the current session. New and reopened sessions start off unless you supply a launch flag. Hooman never saves the choice in a provider, model or conversation.

For titles, Hooman sends a short, tool-free request with optional reasoning off, independently of chat effort. Models that require reasoning can still use it for chat and titles.

The top-level [`reasoning` setting](/hooman/guides/configuration/#global-reasoning-display) only changes how the CLI displays thoughts.

## LLM metadata

Each LLM entry may carry an optional `metadata` block used to display context-window utilization and cumulative session cost in the chat status bar, the VS Code extension footer, and via ACP `usage_update`:

```json
{
  "name": "Haiku 4.5",
  "provider": "Anthropic gateway",
  "metadata": {
    "name": "claude-haiku-4.5",
    "context": 131072,
    "costs": { "input/m": 1, "cache/m": 0.1, "output/m": 5 },
    "modality": { "text": true, "image": true, "pdf": true }
  },
  "options": { "model": "claude-haiku-4.5" },
  "default": true
}
```

- `metadata.name` is required when the block is present, and is the identifier looked up in the [models.dev](https://models.dev) catalog (cached under `~/.hooman/cache/`, refreshed at most once daily). When `metadata` is omitted, `options.model` is used as the lookup name.
- `metadata.context` (window size in tokens) and `metadata.costs` (USD per million tokens; `"cache/m"` prices cached-input reads) override whatever models.dev resolves.
- `metadata.modality` can explicitly override the model's advertised input modalities (`text`, `image`, `pdf`, `audio`, `video`). At runtime, attachments, ACP image/audio/blob blocks, and filesystem `read_file` / `read_multiple_files` with `binary: true` all use the resolved modality (config override → models.dev → text-only). Unsupported modalities become diagnostics/text (or base64 for unknown binaries) instead of forcing media blocks the model cannot accept. Editable from `/config` and the VS Code settings editor.
- If neither the config nor models.dev yields the data, context usage and cost are simply not shown.
- For local providers (llama.cpp, MLX, Ollama), catalog costs are never applied — local inference is free, and the catalog prices the hosted API serving the same model id — so only the context window resolves and no `$` cost is displayed. An explicit `metadata.costs` block still wins if you set one.

Local providers (llama.cpp, MLX and Ollama) use cached catalog data only. Ollama setup offers models installed on the selected server. Local model files may require a separate first-use download.

Resolution merges config-provided metadata over the models.dev catalog: model ids are matched with separator normalization plus boundary containment (so `claude-haiku-4.5`, `anthropic/claude-sonnet-4-5`, and Bedrock's region-prefixed ids all resolve), preferring the provider whose id equals the model's canonical lab. Per-request cost is computed from additive-shape usage and accumulated at the rates of the model that served each request; once a request with usage runs unpriced, cost reporting stops for the session rather than under-reporting.

Context usage is a property of the conversation, not the model: switching models carries the `used` tokens over and rescales them against the new model's window, while accrued cost is kept.
