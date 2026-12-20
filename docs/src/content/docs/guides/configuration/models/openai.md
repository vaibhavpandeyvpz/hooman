---
title: OpenAI
description: Configure the openai provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `openai`. Defaults to the OpenAI Responses API.

The same saved provider can serve [transcription, decisions and text to speech](/hooman/guides/voice/#how-provider-names-work). Use `openai` for direct TTS and `litellm` for a gateway with a custom `baseURL`. Select each deployment separately.

## Provider options

| Field     | Type                     | Notes                                                                            |
| --------- | ------------------------ | -------------------------------------------------------------------------------- |
| `apiKey`  | string                   | Required (or set via environment).                                               |
| `baseURL` | string                   | Optional. Override the API endpoint.                                             |
| `headers` | `Record<string, string>` | Optional. Extra HTTP headers.                                                    |
| `api`     | `"responses" \| "chat"`  | Optional. Which OpenAI-compatible API surface to use; defaults to `"responses"`. |

`api: "responses"` (the default) streams reasoning (`response.reasoning_summary_text.delta`) so it shows up in the UI. `api: "chat"` is for OpenAI-compatible MaaS/proxies that do not implement the Responses API — it does **not** surface reasoning, since the SDK's Chat adapter drops `reasoning_content`. For a proxy that only exposes thinking via chat `reasoning_content` (e.g. Kimi/Moonshot), route it through [`moonshot`](/hooman/guides/configuration/models/moonshot/) or [`openrouter`](/hooman/guides/configuration/models/openrouter/) instead.

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. When enabled, Responses requests the selected effort and automatic summaries. Chat Completions uses `reasoning_effort` on compatible endpoints.

## Example configs

```json
{
  "name": "OpenAI",
  "provider": "openai",
  "options": {
    "apiKey": "${secret:openai:api-key}"
  }
}
```

```json
{
  "name": "GPT-5",
  "provider": "OpenAI",
  "options": {
    "model": "gpt-5"
  },
  "default": true
}
```

Chat Completions mode against an OpenAI-compatible proxy that doesn't implement Responses:

```json
{
  "name": "OpenAI Proxy",
  "provider": "openai",
  "options": {
    "apiKey": "${secret:openai:api-key}",
    "baseURL": "https://litellm.internal/v1",
    "api": "chat"
  }
}
```

```json
{
  "name": "GPT-4o (Chat API)",
  "provider": "OpenAI Proxy",
  "options": {
    "model": "gpt-4o"
  }
}
```
