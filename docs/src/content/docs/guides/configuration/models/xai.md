---
title: xAI
description: Configure the xai provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `xai`. Talks to the xAI (Grok) API.

## Provider options

| Field     | Type                     | Notes                                |
| --------- | ------------------------ | ------------------------------------ |
| `apiKey`  | string                   | Required (or set via environment).   |
| `baseURL` | string                   | Optional. Override the API endpoint. |
| `headers` | `Record<string, string>` | Optional. Extra HTTP headers.        |

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. For models with two effort levels, minimal and low map to low, while medium and high map to high.

## Example configs

```json
{
  "name": "xAI",
  "provider": "xai",
  "options": {
    "apiKey": "${secret:xai:api-key}"
  }
}
```

```json
{
  "name": "Grok 4.3",
  "provider": "xAI",
  "options": {
    "model": "grok-4.3"
  },
  "default": true
}
```
