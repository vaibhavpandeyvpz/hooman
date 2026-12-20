---
title: llama.cpp
description: Configure the llama-cpp provider — in-process GGUF inference via node-llama-cpp, with models fetched from the Hugging Face Hub.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `llama-cpp`. Runs GGUF models in-process via [node-llama-cpp](https://node-llama-cpp.withcat.ai/) — no separate server required. This is the default choice in first-run [setup](/hooman/guides/cli/#hooman-setup): selecting llama.cpp writes two model presets — `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M` and `unsloth/Qwen3.5-2B-GGUF:Q4_K_M` — so you can start with no API keys. On Apple Silicon you can pick [MLX](/hooman/guides/configuration/models/mlx/) in the same wizard instead. Weights are downloaded from the Hugging Face Hub (via `@huggingface/hub`) into `~/.hooman/cache/huggingface` on first use and reused afterwards.

## Provider options

| Field         | Type              | Notes                                                                                                                                                                            |
| ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hfToken`     | string            | Optional. Hugging Face access token for gated/private repos. Falls back to the `HF_TOKEN` env var.                                                                               |
| `gpu`         | string or `false` | Optional. `"auto"` (the default when unset), `"metal"`, `"cuda"`, `"vulkan"`, or `false` for CPU-only inference.                                                                 |
| `context`     | number            | Optional. Context size in tokens. A per-LLM `options.context` overrides it; when both are absent, node-llama-cpp adapts it to the model's training context and available memory. |
| `promptCache` | boolean           | Optional. Omit or set `false` to disable caching. Setup sets `true` for [live KV reuse and local snapshots](#sessions-and-prompt-caching).                                       |

## Local runtime settings

For example, to request GPU offload and flash attention with a 128K window (131,072 tokens), set the provider and model entries in `~/.hooman/config.json` like this:

```json
{
  "providers": [
    {
      "name": "llama.cpp",
      "provider": "llama-cpp",
      "options": {
        "gpuLayers": 99,
        "flashAttention": true,
        "promptCache": true
      }
    }
  ],
  "llms": [
    {
      "name": "Qwen3.5 2B",
      "provider": "llama.cpp",
      "options": {
        "model": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
        "context": 131072
      }
    }
  ]
}
```

Model options override provider defaults for all three settings.

- `gpuLayers` (`-ngl`) requests a nonnegative number of layers to offload. Use `0` for CPU layers or omit it for automatic placement.
- `flashAttention` (`-fa`) accepts `true` or `false`. Omit it for automatic selection. Support depends on the model and backend.
- `context` (`-c`) sets the requested window in tokens. Hooman tries the configured size first. If memory is insufficient or context creation fails, it asks node-llama-cpp to estimate a window up to the requested size with a batch of 128. It tries that estimate once. If you omit `context`, Hooman uses the runtime estimate from the start. A failed estimate or allocation returns an error. The usage gauge and compaction limit reflect the actual allocation.

Hooman uses one sequence per context. The in-process provider does not accept raw server arguments. To use speculative decoding with `--spec-type draft-mtp` and `--spec-draft-n-max`, run a compatible `llama-server` with MTP weights and connect through the [OpenAI provider](/hooman/guides/configuration/models/openai/) with `api: "chat"` and the server's `/v1` base URL.

### Sessions and prompt caching

Chats in the same Hooman process share loaded weights when the GGUF path, backend and GPU layer settings match. Each chat gets its own context on first use. Switching between open VS Code tabs keeps warm contexts available. Separate processes load their own weights.

Hooman releases idle contexts after five minutes. Before allocating another context, it also releases the least recently used idle contexts if free VRAM drops below the runtime reserve plus 10% of total VRAM. Active generations stay in memory. The next prompt recreates any released context using the allocation rules above.

CLI and VS Code setup set `"promptCache": true` in the llama.cpp provider’s `options` for both bundled models. We recommend this for faster follow-ups and session restores. If you omit the field or set it to `false`, Hooman processes the full prompt on each turn and skips disk snapshots. Loaded weights can still be shared.

With `promptCache` enabled, Hooman can reuse matching system instructions and tool definitions across chats in the same project. Conversation history is cached separately for each session. Hooman saves stable prefixes before the newest user message, so resuming may still require processing recent turns. A change in the model, runtime, tools, instructions or chat history can invalidate a saved prefix.

KV files can contain sensitive prompt data. Hooman stores them locally under `~/.hooman/projects/<project-id>/llama-kv/`. The cache targets 2 GiB per project and prunes entries unused for 24 hours on subsequent writes. Deleting a session removes its private cache. Disabling caching leaves existing files on disk. You can remove the cache directory while Hooman is stopped without losing conversation transcripts.

### NVIDIA CUDA on Windows and Linux (x64)

Hooman uses the CUDA libraries installed on your system. If CUDA already works with [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/CUDA), skip to [Check CUDA in Hooman](#check-cuda-in-hooman). Otherwise, start with a compatible [NVIDIA driver](https://www.nvidia.com/drivers) and install the CUDA runtime and cuBLAS using NVIDIA's packages. The examples below use [CUDA 13.1 Update 1](https://developer.nvidia.com/cuda-13-1-1-download-archive).

#### Windows

1. In [NVIDIA's CUDA Toolkit downloads](https://developer.nvidia.com/cuda-downloads), select Windows, x86_64, your Windows version, and the network installer.
2. Run the installer. For a minimal installation, select the CUDA Runtime and cuBLAS runtime components. NVIDIA lists these as `cudart_13.1` and `cublas_13.1` in the [Windows installation guide](https://docs.nvidia.com/cuda/archive/13.1.1/cuda-installation-guide-microsoft-windows/index.html). The suffix varies by release.

Hooman checks `%CUDA_PATH%\bin\x64` and `%CUDA_PATH%\bin` for the CUDA 13 libraries. If discovery fails, check that `CUDA_PATH` points to the toolkit directory and that one of those folders contains `cudart64_13.dll`, `cublas64_13.dll`, and `cublasLt64_13.dll`. Hooman also checks `~/.hooman/bin/cuda/` (or `%HOOMAN_HOME%\bin\cuda`) for a private installation.

#### Linux

Follow the [NVIDIA Linux installation guide](https://docs.nvidia.com/cuda/cuda-installation-guide-linux/index.html) to enable the CUDA package repository for your distribution. For example, on [Ubuntu 24.04 x86_64](https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2404/x86_64/), install just the two runtime packages after enabling the repository.

```sh
sudo apt update
sudo apt install cuda-cudart-13-1 libcublas-13-1
```

For a custom installation, make sure the process that starts Hooman can find the CUDA shared libraries. Follow NVIDIA's post-installation instructions for `LD_LIBRARY_PATH` if needed.

#### Check CUDA in Hooman

Restart the terminal or fully restart VS Code so it picks up the new environment. Set `"gpu": "cuda"` in the `llama-cpp` provider's `options` and send a prompt to a local GGUF model. This requires the CUDA backend and exposes a loading error if CUDA is unavailable. Leave `gpuLayers` unset for automatic offload. To allow fallback to Vulkan or CPU, restore `"gpu": "auto"` (the default).

## Model spec

The LLM entry's `options.model` accepts:

- `owner/repo` — a Hugging Face GGUF repo. The repo's GGUF file is auto-detected; when several quant variants exist, common quantizations are preferred (Q4_K_M first).
- `owner/repo:QUANT` — pick the variant matching a quant tag, llama.cpp style (e.g. `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M`, one of the bundled presets).
- `owner/repo/path/to/file.gguf` — pin an exact file. Sharded GGUFs are supported; point at the first shard and the siblings are fetched too.
- A local `.gguf` path (absolute, `./relative`, or `~/`-prefixed).

An optional `hf:` prefix is accepted and stripped.

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Off sets the thought budget to zero. The minimal, low, medium and high levels allow 1,024, 2,048, 4,096 and 8,192 thought tokens respectively. Titles always use a zero budget.

## Example configs

Bundled presets from the Hub (matches a llama.cpp first-run setup):

```json
{
  "name": "llama.cpp",
  "provider": "llama-cpp",
  "options": { "promptCache": true }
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
      "model": "unsloth/Qwen3.5-2B-GGUF:Q4_K_M",
      "context": 131072
    },
    "default": false
  }
]
```

Both presets set `options.context` to 128K (131,072 tokens). The per-LLM `context` is honored by the local providers (this one and [MLX](/hooman/guides/configuration/models/mlx/)) and overrides the provider-level `context`; the configured value also feeds the context-usage gauge, taking precedence over the models.dev catalog (an explicit `metadata.context` still wins).

:::note
Google's official `google/gemma-4-E2B-it-qat-q4_0-gguf` GGUF currently ships a malformed metadata entry (an empty key) that llama.cpp's parser rejects (`GGML_ASSERT(!key.empty())`), crashing the process on load — use the unsloth conversion above instead.
:::

This CPU-only example pins a file from a gated repository. It omits `promptCache`, so each turn processes the full prompt and Hooman reads and writes no KV snapshots.

```json
{
  "name": "llama.cpp CPU",
  "provider": "llama-cpp",
  "options": {
    "hfToken": "${secret:huggingface:token}",
    "gpu": false,
    "context": 131072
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
