---
title: llama.cpp
description: Configure the llama-cpp provider — in-process GGUF inference via node-llama-cpp, with models fetched from the Hugging Face Hub.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `llama-cpp`. Runs GGUF models in-process via [node-llama-cpp](https://node-llama-cpp.withcat.ai/) — no separate server required. This is the default choice in first-run [setup](/hooman/guides/cli/#hooman-setup): selecting llama.cpp writes two model presets — `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M` and `unsloth/Qwen3.5-2B-MTP-GGUF:Q4_K_M` — so you can start with no API keys. On Apple Silicon you can pick [MLX](/hooman/guides/configuration/models/mlx/) in the same wizard instead. Weights are downloaded from the Hugging Face Hub (via `@huggingface/hub`) into `~/.hooman/cache/huggingface` on first use and reused afterwards.

## Provider options

| Field         | Type              | Notes                                                                                                                                                                                                         |
| ------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hfToken`     | string            | Optional. Hugging Face access token for gated/private repos. Falls back to the `HF_TOKEN` env var.                                                                                                            |
| `gpu`         | string or `false` | Optional. `"auto"` (the default when unset), `"metal"`, `"cuda"`, `"vulkan"`, or `false` for CPU-only inference.                                                                                              |
| `context`     | number            | Optional. Context size in tokens. A per-LLM `options.context` overrides it; when both are absent, node-llama-cpp adapts it to the model's training context and available memory.                              |
| `promptCache` | boolean           | Optional, default `true`. Reuse KV state evaluated by previous turns (prompt caching), so continuing a conversation only prefills the new tokens. Set `false` to re-prefill the full conversation every turn. |
| `reasoning`   | object            | Optional. See [Reasoning](/hooman/guides/configuration/models/#reasoning-options).                                                                                                                            |

## Local runtime settings

For example, to request GPU offload and flash attention with a 32,768-token window, set the provider and model entries in `~/.hooman/config.json` like this:

```json
{
  "providers": [
    {
      "name": "llama.cpp",
      "provider": "llama-cpp",
      "options": { "gpuLayers": 99, "flashAttention": true }
    }
  ],
  "llms": [
    {
      "name": "Qwen3.5 2B",
      "provider": "llama.cpp",
      "options": {
        "model": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
        "context": 32768
      }
    }
  ]
}
```

Model options override provider defaults for all three settings.

- `gpuLayers` (`-ngl`) requests a nonnegative number of layers to offload. Use `0` for CPU layers or omit it for automatic placement.
- `flashAttention` (`-fa`) accepts `true` or `false`. Omit it for automatic selection. Support depends on the model and backend.
- `context` (`-c`) sets the requested window in tokens. If a window above 8,192 tokens fails to allocate, Hooman retries with a smaller batch. The runtime can then reduce the window down to 8,192 tokens if necessary. The usage gauge and compaction limit reflect the actual allocation. Agent mode needs room for the system prompt and tool definitions, which can exceed 8,192 tokens before you send a message.

Hooman uses one sequence per context. The in-process provider does not accept raw server arguments. To use speculative decoding with `--spec-type draft-mtp` and `--spec-draft-n-max`, run a compatible `llama-server` with MTP weights and connect through the [OpenAI provider](/hooman/guides/configuration/models/openai/) with `api: "chat"` and the server's `/v1` base URL.

### CUDA on Windows x64

Leave the provider's `gpu` option on `"auto"` to allow fallback to Vulkan or CPU. To require CUDA, set `"gpu": "cuda"` in the provider options.

Install a compatible NVIDIA driver and follow the [node-llama-cpp CUDA guide](https://node-llama-cpp.withcat.ai/guide/CUDA). Hooman checks `%CUDA_PATH%\bin\x64` and `%CUDA_PATH%\bin` for the CUDA 13 runtime. For a Hooman-only installation, place NVIDIA's `cudart64_13.dll`, `cublas64_13.dll`, and `cublasLt64_13.dll` together in `~/.hooman/bin/cuda/` (or `%HOOMAN_HOME%\bin\cuda`). Hooman adds the first complete directory to its process PATH. Restart the CLI or reload the VS Code window after installation.

## Model spec

The LLM entry's `options.model` accepts:

- `owner/repo` — a Hugging Face GGUF repo. The repo's GGUF file is auto-detected; when several quant variants exist, common quantizations are preferred (Q4_K_M first).
- `owner/repo:QUANT` — pick the variant matching a quant tag, llama.cpp style (e.g. `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M`, one of the bundled presets).
- `owner/repo/path/to/file.gguf` — pin an exact file. Sharded GGUFs are supported; point at the first shard and the siblings are fetched too.
- A local `.gguf` path (absolute, `./relative`, or `~/`-prefixed).

An optional `hf:` prefix is accepted and stripped.

## Reasoning

Providing `reasoning` enables thinking on reasoning-capable GGUFs: the chat template is configured to allow thought segments (Qwen3 thinking mode, Gemma 4 reasoning turns, gpt-oss/Harmony native reasoning-effort levels), and `reasoning.effort` caps thought tokens via node-llama-cpp's thought budget (`minimal`→1024, `low`→2048, `medium`→4096, `high`→8192; default `medium`). Omit `reasoning` to disable thinking — templates are told to discourage thoughts and the thought budget is forced to `0`, which also reins in models that always think (e.g. DeepSeek-R1 distills). `summary`/`display` are not used.

## Example configs

Bundled presets from the Hub (matches a llama.cpp first-run setup):

```json
{
  "name": "llama.cpp",
  "provider": "llama-cpp",
  "options": {}
}
```

```json
[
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
      "model": "unsloth/Qwen3.5-2B-MTP-GGUF:Q4_K_M",
      "context": 262144
    },
    "default": false
  }
]
```

Each preset pins `options.context` to the model's full training window (128K for Gemma 4 E2B, 256K for Qwen3.5 2B). The per-LLM `context` is honored by the local providers (this one and [MLX](/hooman/guides/configuration/models/mlx/)) and overrides the provider-level `context`; the configured value also feeds the context-usage gauge, taking precedence over the models.dev catalog (an explicit `metadata.context` still wins).

:::note
Google's official `google/gemma-4-E2B-it-qat-q4_0-gguf` GGUF currently ships a malformed metadata entry (an empty key) that llama.cpp's parser rejects (`GGML_ASSERT(!key.empty())`), crashing the process on load — use the unsloth conversion above instead.
:::

Gated repo with a pinned quant file and CPU-only inference:

```json
{
  "name": "llama.cpp CPU",
  "provider": "llama-cpp",
  "options": {
    "hfToken": "${secret:huggingface:token}",
    "gpu": false,
    "context": 8192
  }
}
```

```json
{
  "name": "Qwen3 8B Q4",
  "provider": "llama.cpp CPU",
  "options": {
    "model": "Qwen/Qwen3-8B-GGUF/Qwen3-8B-Q4_K_M.gguf",
    "temperature": 0.7
  }
}
```

First use of a Hub model downloads the weights, which can take a while for large files; subsequent runs load from the cache. Downloads report live progress — percent, transferred/total size, speed, and ETA — on every surface: a progress bar above the composer in `chat`, a progress line on stderr in `exec` and `daemon`, and a download strip in the [VS Code extension](/hooman/guides/vscode/). Sharded GGUFs report per-shard progress.
