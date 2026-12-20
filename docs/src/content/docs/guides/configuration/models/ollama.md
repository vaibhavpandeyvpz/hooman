---
title: Ollama
description: Configure the ollama provider — options, reasoning, and example configs.
---

Runtime provider id: `ollama`. Talks to a local (or remote) Ollama instance — no API key required.

## Provider options

| Field     | Type   | Notes                                            |
| --------- | ------ | ------------------------------------------------ |
| `baseURL` | string | Optional. Defaults to the local Ollama instance. |

Normalized `temperature` on the LLM entry is mapped into Ollama's `options.temperature`.

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Off sends `think: false`. Minimal and low map to `low`, while medium and high use the corresponding Ollama level.

## Example configs

Local instance with the default Ollama endpoint:

```json
{
  "name": "Ollama",
  "provider": "ollama",
  "options": {}
}
```

```json
{
  "name": "Default",
  "provider": "Ollama",
  "options": {
    "model": "gemma4:e4b"
  },
  "default": true
}
```

Remote Ollama instance

```json
{
  "name": "Ollama Remote",
  "provider": "ollama",
  "options": {
    "baseURL": "http://ollama.internal:11434"
  }
}
```

```json
{
  "name": "Qwen3",
  "provider": "Ollama Remote",
  "options": {
    "model": "qwen3:32b",
    "temperature": 0.7
  }
}
```
