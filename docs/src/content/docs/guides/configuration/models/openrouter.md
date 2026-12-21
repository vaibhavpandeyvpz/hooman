---
title: OpenRouter
description: Configure the openrouter provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `openrouter`. Uses the openai-compatible adapter, so reasoning streams for reasoning models.

## Provider options

| Field     | Type                     | Notes                                                              |
| --------- | ------------------------ | ------------------------------------------------------------------ |
| `apiKey`  | string                   | Required (or set via environment).                                 |
| `baseURL` | string                   | Optional. Defaults to `https://openrouter.ai/api/v1` when omitted. |
| `headers` | `Record<string, string>` | Optional. Extra HTTP headers.                                      |

Model names are usually provider-qualified ids such as `anthropic/claude-sonnet-4-5`.

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Hooman passes the selected effort to OpenRouter. The available levels depend on the routed model.

## Example configs

```json
{
  "name": "OpenRouter",
  "provider": "openrouter",
  "options": {
    "apiKey": "${secret:openrouter:api-key}"
  }
}
```

```json
{
  "name": "Gemma via OpenRouter",
  "provider": "OpenRouter",
  "options": {
    "model": "google/gemma-4-26b-a4b-it:free"
  },
  "default": true
}
```
