---
title: MLX
description: Configure the mlx provider — in-process Apple MLX inference via mlex.js, with MLX-format models fetched from the Hugging Face Hub.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `mlx`. Runs MLX-format models in-process on Apple Silicon via [mlex.js](https://github.com/vaibhavpandeyvpz/mlex) (Metal GPU) — no separate server required. Choosing MLX in first-run [setup](/hooman/guides/cli/#hooman-setup) writes two presets — `Gemma 4 E2B (MLX)` ([mlx-community/gemma-4-e2b-it-OptiQ-4bit](https://huggingface.co/mlx-community/gemma-4-e2b-it-OptiQ-4bit)) and `Qwen3.5 2B (MLX)` ([mlx-community/Qwen3.5-2B-OptiQ-4bit](https://huggingface.co/mlx-community/Qwen3.5-2B-OptiQ-4bit)). (Setup defaults to [llama.cpp](/hooman/guides/configuration/models/llama-cpp/); pick MLX explicitly on Apple Silicon.) Both presets use a 128K context window (131,072 tokens). Both are small enough for fast prefill on CPU-bound agent turns (large system prompt + tool schemas); bigger MLX checkpoints work but prefill noticeably slower. Weights are downloaded from the Hugging Face Hub (via `@huggingface/hub`) into `~/.hooman/cache/huggingface` on first use and reused afterwards.

:::note
Apple Silicon only. The prebuilt `mlex.js` binaries additionally require **macOS 26 or newer** — on older macOS or non-Mac platforms the provider fails at load time with a native-module error.
:::

## Supported models

`mlex.js` implements a fixed set of architectures, detected from the repo's `config.json` `model_type`:

| Architecture    | `model_type`                                  | Notes                                                    |
| --------------- | --------------------------------------------- | -------------------------------------------------------- |
| Qwen2 / Qwen2.5 | `qwen2`, `llama`                              | Also covers MiniCPM5 and similar vanilla-GQA checkpoints |
| Qwen3           | `qwen3`                                       | Dense                                                    |
| Qwen3.5 / 3.6   | `qwen3_5`, `qwen3_5_moe` (+ `_text` variants) | Dense and MoE, GatedDeltaNet hybrid                      |
| Gemma 4         | `gemma4`, `gemma4_text`                       | Text-only and multi-modal (vision/audio) variants        |
| Nemotron 3 (H)  | `nemotron_h`                                  | Hybrid Mamba2/attention                                  |
| DharaAR         | `dhara_ar`                                    | Canon-conv LLaMA3-style GQA                              |

Any quantization scheme MLX ships loads across all of these: dense **bf16/fp16**, **affine 2–8 bit** at any group size (mlx-community's standard `-4bit`/`-8bit` conversions), **mxfp4/mxfp8/nvfp4**, and mixed per-layer precision recipes such as **OptiQ** or **Google QAT** exports. The repo must be in MLX format — safetensors weights plus `config.json`/tokenizer files, e.g. [mlx-community](https://huggingface.co/mlx-community) conversions.

Multi-modal Gemma 4 checkpoints accept image input; images attached to the conversation are passed through the model's vision tower automatically.

## Provider options

| Field         | Type                                                                          | Notes                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hfToken`     | string                                                                        | Optional. Hugging Face access token for gated/private repos. Falls back to the `HF_TOKEN` env var.                                                                                         |
| `context`     | number                                                                        | Optional. Declared context window in tokens (per-LLM `options.context` overrides it). MLX allocates KV state dynamically, so this feeds the context-usage gauge rather than sizing memory. |
| `promptCache` | `{ minTokens?, maxEntries?, ttl?, maxBytes?, persist? }` \| `false` \| `null` | Optional. Controls memory reuse and local text snapshots.                                                                                                                                  |

## Sessions and prompt caching

Setup sets `"promptCache": {}` to enable in-memory caching. Omitting the field, setting it to `false` or using `null` disables both memory and disk reuse. Configure the provider in `hooman config` or VS Code Settings.

| Option       | Default | Behavior                                                                                                                                  |
| ------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `maxEntries` | 16      | Maximum number of cached prefixes.                                                                                                        |
| `ttl`        | 300     | Seconds an idle entry stays in memory.                                                                                                    |
| `minTokens`  | 8       | Minimum sequence length for in-memory retention.                                                                                          |
| `maxBytes`   | Unset   | Optional byte budget for retained token IDs and tensors. Zero disables memory retention. This excludes model weights and active requests. |
| `persist`    | `false` | Save text snapshots for reopening sessions across process restarts.                                                                       |

For example, to limit the memory cache to 512 MiB and allow disk snapshots, set the provider's options as follows.

```json
{
  "promptCache": { "maxBytes": 536870912, "persist": true }
}
```

The cache evicts least recently used entries when active MLX allocations exceed 90% of the MLX allocator limit. Sessions in one process share weights when they use the same resolved checkpoint and pool sizing. Switching disk persistence alone keeps the shared weights. Separate processes load independently.

A cache hit requires the complete saved token sequence to match the start of the new rendered prompt. Template changes, edited history and changed attachments can cause a cold prefill. Images can reuse memory with matching attachments. Disk snapshots are text-only.

:::caution
Snapshots contain unencrypted model state that may reveal conversation data. Hooman keeps one file per session in the project's `mlx-kv` directory beside `sessions`. It removes the file on session deletion. During cache use it discards files older than 24 hours and trims the directory to 2 GiB after a successful turn. Turning persistence off stops reads and writes without erasing existing files.
:::

Cancelling a turn or closing a session signals the active MLX request. Text prefill checks for cancellation between 512-token chunks and generation checks during decoding. Already submitted GPU work can finish first. Title generation and memory extraction do not replace session snapshots.

## Model spec

The LLM entry's `options.model` accepts:

- `owner/repo` — a Hugging Face repo in MLX format (e.g. `mlx-community/Qwen3.5-2B-OptiQ-4bit`). All model files (config, safetensors shards, tokenizer assets) are downloaded, pinned to one revision.
- A local MLX model directory (absolute, `./relative`, or `~/`-prefixed) containing `config.json` and safetensors weights.

An optional `hf:` prefix is accepted and stripped.

LLM entries also support `temperature`, `topP`, `maxTokens`, and `context` (context window in tokens; overrides the provider-level `context` and feeds the context-usage gauge — an explicit `metadata.context` still wins over both).

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Off disables thinking in the template. The minimal, low, medium and high budgets are 1,024, 2,048, 4,096 and 8,192 tokens. When the budget runs out, the runtime closes the thought and continues with the answer.

## Tool calling

Tools are declared with their standard JSON Schema parameters — no schema conversion or grammar subset applies. The runtime renders the schema through the model's own chat template and parses issued calls back out of the reply natively (Hermes JSON, the XML `<function=...>` convention newer Qwen3.5/Nemotron templates use, and Gemma's native call syntax are all handled).

## Example configs

Out-of-the-box presets (matches the default `config.json`):

```json
{
  "name": "mlx",
  "provider": "mlx",
  "options": {
    "promptCache": {}
  }
}
```

```json
[
  {
    "name": "Gemma 4 E2B (MLX)",
    "provider": "mlx",
    "options": {
      "model": "mlx-community/gemma-4-e2b-it-OptiQ-4bit",
      "context": 131072
    },
    "default": false
  },
  {
    "name": "Qwen3.5 2B (MLX)",
    "provider": "mlx",
    "options": {
      "model": "mlx-community/Qwen3.5-2B-OptiQ-4bit",
      "context": 131072
    },
    "default": false
  }
]
```

Gated repo with an access token:

```json
{
  "name": "mlx gated",
  "provider": "mlx",
  "options": {
    "hfToken": "${secret:huggingface:token}"
  }
}
```

First use of a Hub model downloads the weights, which can take a while for large repos; subsequent runs load from the cache. Downloads report live progress — percent, transferred/total size, speed, and ETA — on every surface: a progress bar above the composer in `chat`, a progress line on stderr in `exec` and `daemon`, and a download strip in the [VS Code extension](/hooman/guides/vscode/). Multi-shard safetensors report per-shard progress.

See [Sessions and prompt caching](#sessions-and-prompt-caching) for reuse across turns and restarts.
