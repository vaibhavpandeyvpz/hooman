# Hooman Providers And LLMs Reference

Detailed provider-specific options for `~/.hooman/config.json` `providers` and `llms`.

## LLMs array

Each element of `llms` has:

- `name`: non-empty label for this entry.
- `provider`: provider reference name. It must match one of the entries in top-level `providers`.
- `options.model`: model id passed to the resolved runtime provider.
- `options.temperature`: optional normalized temperature override.
- `options.topP`: optional normalized nucleus-sampling override.
- `options.maxTokens`: optional normalized output token limit.
- `options.context`: optional context size in tokens; only honored by the local `llama-cpp` and `mlx` providers (overrides the provider-level `context`), other providers ignore it. For llama-cpp it sizes the actual llama.cpp context; for mlx it declares the usable window. Both feed the context-usage gauge (an explicit `metadata.context` still wins).
- `default`: boolean; mark one entry `"default": true` for the active model.
- `metadata`: optional model metadata used for context-window utilization, session-cost display, and input modality overrides. When present, `metadata.name` is required — the model identifier looked up on models.dev (defaults to `options.model` when `metadata` is omitted). Optional overrides: `metadata.context` (context window size in tokens), `metadata.costs` (USD per million tokens: required `"input/m"` and `"output/m"`, optional `"cache/m"` for cached-input reads; when omitted, cache read/write prices are derived from models.dev's cache-to-input ratios scaled to `"input/m"`), and `metadata.modality` (`text`, `image`, `pdf`, `audio`, `video`; unspecified fields default from models.dev, then to text-only). Anything not provided is resolved from the models.dev catalog; when neither source resolves prices/context, context usage and cost are simply not shown.

Example `metadata` block:

```json
{
  "name": "Haiku 4.5",
  "provider": "LiteLLM Anthropic",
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

## Providers array

Each element of `providers` has:

- `name`: non-empty reference name used by `llms[].provider`.
- `provider`: runtime provider id such as `"openai"`, `"bedrock"`, or `"ollama"`.
- `options`: provider-specific shared settings such as API keys, base URL, headers, region, or AWS credentials.

Supported `providers[].provider` values:

```json
[
  "anthropic",
  "azure",
  "bedrock",
  "google",
  "groq",
  "llama-cpp",
  "minimax",
  "mlx",
  "moonshot",
  "ollama",
  "openai",
  "openrouter",
  "xai"
]
```

Common shape:

```json
{
  "providers": [
    {
      "name": "Anthropic",
      "provider": "anthropic",
      "options": {
        "apiKey": "${secret:anthropic:api-key}"
      }
    }
  ],
  "llms": [
    {
      "name": "Claude Sonnet",
      "provider": "Anthropic",
      "options": {
        "model": "claude-sonnet-4-6",
        "temperature": 0.2,
        "maxTokens": 4096
      },
      "default": true
    }
  ]
}
```

## Provider notes

Reasoning effort is session-only and starts off. Never add reasoning options to providers or models. Use `/effort`, `--effort` or the VS Code or ACP effort selector. See [CLI thought display](SKILL.md#global-reasoning-display) for the separate display preference.

Local inference (llama.cpp, MLX and Ollama) uses only cached models.dev metadata. Set context and input modalities explicitly when needed. Ollama setup lists installed models from the configured server.

For [voice configuration](voice.md), reuse the exact saved provider name in `transcriptions[].provider`, `voice.decision.provider` or `voice.tts.connection`. Preserve all three references when renaming a provider. Check them before removal. OpenAI gateways use the `litellm` TTS engine. Google providers support `gemini` speech, and ADC also supports `google` Cloud TTS. For Gemini Live on Vertex AI, check that the saved region supports the model. Use [speech transport](voice.md#speech-transport) to select the API. The built-in `audio-cpp` provider handles transcription and synthesis independently. Setup uses Cohere Transcribe 2.0 Nano and Pocket TTS with Alba. Choose other [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or enter a local model path in Voice settings. audio.cpp, native and ElevenLabs speech need no entry in `providers` or `llms`.

- `anthropic`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`. LLM `options` support `model`, `temperature`, and `maxTokens`.
- `azure`: provider `options` support optional `resourceName`, optional `baseURL`, optional `apiKey`, optional `headers`, optional `apiVersion`, optional `useDeploymentBasedUrls`. LLM `options` support `model`, `temperature`, and `maxTokens`. The `model` value should be your Azure deployment name.
- `bedrock`: provider `options` support `region`, `accessKeyId`, `secretAccessKey`, `sessionToken`, optional `apiKey`. For budgeted thinking, keep `maxTokens` above the budget. LLM `options` support `model`, `temperature`, and `maxTokens`.
- `google`: use `auth: "apiKey"` with `apiKey` set to a reference such as `${secret:gemini:api-key}` or a literal key. For Vertex AI use `auth: "adc"` with `project` and optional `location`, omitting `apiKey`. Saved Google providers also support [Gemini Live transcription](voice.md). LLM `options` support `model`, `temperature`, and `maxTokens` (Hooman maps this to the Google SDK's `maxOutputTokens` internally).
- `groq`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`. LLM `options` support `model`, `temperature`, and `maxTokens`.
- `llama-cpp`: runs GGUF models in-process via node-llama-cpp (no server needed); weights are downloaded from the Hugging Face Hub into `~/.hooman/cache/huggingface` on first use. Provider `options` support optional `hfToken` (Hugging Face access token for gated/private repos; falls back to the `HF_TOKEN` env var), optional `gpu` (`"auto"` — default when unset, `"metal"`, `"cuda"`, `"vulkan"`, or `false` for CPU-only), optional `gpuLayers` (nonnegative integer), `flashAttention` (boolean), and `context` (tokens). Per-LLM options override those three provider defaults. Omit them for automatic selection. Hooman tries the configured window first. On an allocation failure it tries one node-llama-cpp estimate capped at that window with a batch of 128. With no configured window it uses one automatic estimate. If the estimate fails, report the error. Recommend `"promptCache": true` in the provider’s `options` for faster follow-ups and session restores. Setup enables it for both presets. Omitting it or setting it to `false` disables live KV reuse and disk snapshots. Explain that enabled caches share matching system and tool prefixes and store session-specific conversation snapshots locally under `~/.hooman/projects/<project-id>/llama-kv/`. Snapshots can contain sensitive data and are unencrypted. The cache targets 2 GiB per project and prunes entries idle for 24 hours on subsequent writes. Hooman releases idle contexts after five minutes or under VRAM pressure. LLM `options.model` accepts a Hugging Face repo (`owner/repo`, GGUF auto-detected preferring common quantizations like Q4_K_M), a repo with a quant tag (`owner/repo:Q8_0`), an exact file (`owner/repo/path/to/file.gguf`), or a local `.gguf` path; the out-of-the-box config ships two entries — `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M` (`context` 131072) and `unsloth/Qwen3.5-2B-GGUF:Q4_K_M` (`context` 131072); `temperature`, `topP`, `maxTokens`, `gpuLayers`, `flashAttention`, and `context` are supported.
- `minimax`: provider `options` support `apiKey`, optional `headers`. Hooman routes this through the Anthropic-compatible MiniMax endpoint automatically.
- `mlx`: runs MLX-format models in-process on Apple Silicon via `mlex.js` (Metal GPU; macOS 26+ for the prebuilt binaries); weights are downloaded from the Hugging Face Hub into `~/.hooman/cache/huggingface` on first use. Supported architectures: Qwen2/2.5, Qwen3, Qwen3.5/3.6 (dense and MoE), Gemma 4 (including multi-modal vision/audio variants), Nemotron 3 (hybrid Mamba2/attention), DharaAR — the repo must be MLX format (e.g. `mlx-community/...`), and every MLX quantization scheme loads (bf16/fp16, affine 2-8 bit, mxfp4/mxfp8/nvfp4, and mixed-precision OptiQ/Google-QAT exports). Provider `options` support optional `hfToken` (Hugging Face access token for gated/private repos; falls back to the `HF_TOKEN` env var), optional `context` (tokens; overridden by a per-LLM `options.context` — MLX allocates KV state dynamically, so this declares the usable window for the context-usage gauge rather than sizing an allocation), optional `promptCache`. Setup uses `{}` for memory reuse (16 entries, 300 seconds idle, minimum 8 tokens). Override `maxEntries`, `ttl`, `minTokens` or `maxBytes` as needed. Zero bytes disables retention in memory. MLX also evicts idle entries under allocator pressure. Omitted, `false` or `null` disables both memory and disk caching. Set `persist: true` inside the object only when the user wants unencrypted text snapshots for session restarts. Hooman prunes the project’s `mlx-kv` directory during use (24 hours, 2 GiB) and removes snapshots on session deletion. Tools use standard JSON Schema natively — no grammar-subset conversion applies. LLM `options.model` accepts a Hugging Face repo (`owner/repo`) or a local MLX model directory (containing `config.json` + safetensors); the out-of-the-box config ships two entries — `mlx-community/gemma-4-e2b-it-OptiQ-4bit` (`context` 131072) and `mlx-community/Qwen3.5-2B-OptiQ-4bit` (`context` 131072); `temperature`, `topP`, `maxTokens`, and `context` are supported.
- `moonshot`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`. Served through the reasoning-aware openai-compatible adapter, so Kimi's `reasoning_content` is surfaced as thinking. When `baseURL` is omitted, Hooman defaults it to `https://api.moonshot.ai/v1`. To reach Kimi through an OpenAI-compatible proxy (e.g. LiteLLM), use this provider with `baseURL` set to the proxy's `/v1` endpoint — the `openai` provider's Chat adapter would otherwise drop Kimi's reasoning. The bundled default Moonshot model id is `kimi-k2.7-code`.
- `ollama`: provider `options` support optional `baseURL`. LLM `options` support `model`, `temperature`, and `maxTokens`.
- `openai`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`, optional `api` (`"responses"` or `"chat"`, defaults to `"responses"`). LLM `options` support `model`, `temperature`, and `maxTokens`. Use `"responses"` (the default) to surface model reasoning/thinking; set `"chat"` for OpenAI-compatible endpoints/proxies that do not implement the Responses API. `"chat"` mode does NOT surface reasoning (the Chat adapter drops `reasoning_content`); for a proxy that only exposes thinking via chat `reasoning_content` (e.g. Kimi/Moonshot), use the `moonshot` or `openrouter` provider instead. Also note the Responses API may return an empty reasoning item for non-OpenAI backends behind a proxy (they won't stream summary text).
- `openrouter`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`. Served through the reasoning-aware openai-compatible adapter, so `reasoning`/`reasoning_content` deltas are surfaced as thinking. LLM `options` support `model`, `temperature`, `topP`, and `maxTokens`. The `model` value is usually a provider-qualified OpenRouter model id such as `google/gemma-4-26b-a4b-it:free` or `anthropic/claude-sonnet-4-5`.
- `xai`: provider `options` support `apiKey`, optional `baseURL`, optional `headers`. LLM `options` support `model`, `temperature`, `topP`, and `maxTokens`. The bundled default xAI model id is `grok-4.3`.

## Examples

```json
{
  "providers": [
    {
      "name": "MiniMax",
      "provider": "minimax",
      "options": {
        "apiKey": "${secret:minimax:api-key}"
      }
    },
    {
      "name": "Kimi",
      "provider": "moonshot",
      "options": {
        "apiKey": "${secret:moonshot:api-key}"
      }
    }
  ],
  "llms": [
    {
      "name": "MiniMax M3",
      "provider": "MiniMax",
      "options": {
        "model": "MiniMax-M3"
      },
      "default": true
    },
    {
      "name": "Kimi K2.7 Code",
      "provider": "Kimi",
      "options": {
        "model": "kimi-k2.7-code"
      },
      "default": false
    }
  ]
}
```

```json
{
  "providers": [
    {
      "name": "Bedrock",
      "provider": "bedrock",
      "options": {
        "region": "us-west-2",
        "accessKeyId": "${secret:aws:id}",
        "secretAccessKey": "${secret:aws:key}",
        "sessionToken": "..."
      }
    }
  ],
  "llms": [
    {
      "name": "Claude Sonnet",
      "provider": "Bedrock",
      "options": {
        "model": "anthropic.claude-sonnet-4-6",
        "temperature": 0.2,
        "maxTokens": 4096
      },
      "default": true
    }
  ]
}
```

When editing `providers` or `llms`, preserve unrelated entries and API keys unless the user asks to remove or replace them.
