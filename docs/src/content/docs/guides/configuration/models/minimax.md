---
title: MiniMax
description: Configure the minimax provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `minimax`. Served through the AI SDK Anthropic adapter (`@ai-sdk/anthropic` via the Strands `VercelModel`), because it reads token usage from the stream's final `message_delta` — MiniMax reports `input_tokens: 0` in `message_start`, which the native Anthropic model would trust.

## Provider options

| Field     | Type                     | Notes                                                                                                                                                      |
| --------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`  | string                   | Required (or set via environment).                                                                                                                         |
| `baseURL` | string                   | Optional. Defaults to the Anthropic-compatible endpoint `https://api.minimax.io/anthropic/v1`; override to reach MiniMax through a gateway (e.g. LiteLLM). |
| `headers` | `Record<string, string>` | Optional. Extra HTTP headers.                                                                                                                              |

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. When enabled, Hooman requests adaptive thinking on supported models. Minimal maps to low.

## Example configs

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

Through a LiteLLM gateway

```json
{
  "name": "MiniMax via LiteLLM",
  "provider": "minimax",
  "options": {
    "apiKey": "${secret:minimax:api-key}",
    "baseURL": "https://litellm.internal/anthropic"
  }
}
```

```json
{
  "name": "MiniMax M3 via LiteLLM",
  "provider": "MiniMax via LiteLLM",
  "options": {
    "model": "MiniMax-M3"
  }
}
```
