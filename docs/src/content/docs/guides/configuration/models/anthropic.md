---
title: Anthropic
description: Configure the anthropic provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `anthropic`. Talks to the native Anthropic Messages API.

## Provider options

| Field     | Type                     | Notes                                |
| --------- | ------------------------ | ------------------------------------ |
| `apiKey`  | string                   | Required (or set via environment).   |
| `baseURL` | string                   | Optional. Override the API endpoint. |
| `headers` | `Record<string, string>` | Optional. Extra HTTP headers.        |

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Hooman requests adaptive thinking on recent Claude models and a token budget on earlier models. It omits custom sampling settings while thinking is enabled.

## Example configs

```json
{
  "name": "Anthropic",
  "provider": "anthropic",
  "options": {
    "apiKey": "${secret:anthropic:api-key}"
  }
}
```

```json
{
  "name": "Claude Sonnet",
  "provider": "Anthropic",
  "options": {
    "model": "claude-sonnet-4-6"
  },
  "default": true
}
```
