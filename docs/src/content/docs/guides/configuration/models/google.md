---
title: Google
description: Configure the google provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `google`. Talks to the Gemini API.

## Provider options

| Field       | Type   | Notes                                                                              |
| ----------- | ------ | ---------------------------------------------------------------------------------- |
| `auth`      | string | Use `apiKey` for the Gemini Developer API or `adc` for Vertex AI.                  |
| `apiKey`    | string | A key or a reference such as `${secret:gemini:api-key}`.                           |
| `project`   | string | Google Cloud project ID. Required for ADC.                                         |
| `location`  | string | Optional Vertex AI location.                                                       |
| `reasoning` | object | Optional. See [Reasoning](/hooman/guides/configuration/models/#reasoning-options). |

Normalized `maxTokens` on the LLM entry is mapped internally to the SDK's `maxOutputTokens`.

## Gemini Live transcription

Select a saved Google provider by name in [voice settings](/hooman/guides/voice/#choose-a-transcription-model). For Vertex AI, configure Application Default Credentials and set `auth` to `adc` with a project ID. Omit `apiKey` for ADC. For the Gemini Developer API, save a key with `hooman secret create gemini:api-key` and use the provider entry below. Google Cloud Speech-to-Text V2 is a separate transcription option. Both saved Google authentication methods support [voice decisions](/hooman/guides/voice/#voice-decisions) and [Gemini TTS](/hooman/guides/voice/#google-cloud-and-gemini). Google Cloud TTS requires a saved ADC provider.

```json
{
  "name": "Gemini",
  "provider": "google",
  "options": { "auth": "apiKey", "apiKey": "${secret:gemini:api-key}" }
}
```

## Reasoning

Setting `reasoning.effort` enables Gemini thinking (`thinkingConfig: { includeThoughts: true, thinkingBudget: -1 }` — dynamic budget); omit `reasoning` to leave thinking at the model default. `summary`/`display` are not used by Google.

## Example configs

```json
{
  "name": "Google",
  "provider": "google",
  "options": {
    "apiKey": "${secret:gemini:api-key}"
  }
}
```

```json
{
  "name": "Gemini Flash",
  "provider": "Google",
  "options": {
    "model": "gemini-2.5-flash",
    "maxTokens": 8192
  },
  "default": true
}
```

With thinking enabled:

```json
{
  "name": "Google Thinking",
  "provider": "google",
  "options": {
    "apiKey": "${secret:gemini:api-key}",
    "reasoning": { "effort": "high" }
  }
}
```

```json
{
  "name": "Gemini Flash (thinking)",
  "provider": "Google Thinking",
  "options": {
    "model": "gemini-2.5-flash"
  }
}
```
