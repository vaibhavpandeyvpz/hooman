---
title: Bedrock
description: Configure the bedrock provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `bedrock`. Talks to Amazon Bedrock's Converse API.

## Provider options

| Field             | Type   | Notes                                                       |
| ----------------- | ------ | ----------------------------------------------------------- |
| `region`          | string | Optional. AWS region.                                       |
| `accessKeyId`     | string | Optional. Must be provided together with `secretAccessKey`. |
| `secretAccessKey` | string | Optional. Must be provided together with `accessKeyId`.     |
| `sessionToken`    | string | Optional. For temporary credentials.                        |
| `apiKey`          | string | Optional. Alternate Bedrock API key auth.                   |

Bedrock can rely on the AWS default credential chain (environment, shared config, instance role, etc.) when explicit credentials are omitted — in that case leave `accessKeyId`/`secretAccessKey`/`apiKey` unset and set only `region` (or nothing, to use the default region too).

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. Claude uses adaptive thinking or a token budget, depending on the model. When using a budget, set the output token limit higher than the thinking budget.

## Example configs

Using the AWS default credential chain:

```json
{
  "name": "Bedrock",
  "provider": "bedrock",
  "options": {
    "region": "us-east-1"
  }
}
```

```json
{
  "name": "Claude Sonnet (Bedrock)",
  "provider": "Bedrock",
  "options": {
    "model": "anthropic.claude-sonnet-4-6"
  },
  "default": true
}
```

Claude Opus with explicit credentials

```json
{
  "name": "Bedrock Explicit",
  "provider": "bedrock",
  "options": {
    "region": "us-west-2",
    "accessKeyId": "${secret:aws:id}",
    "secretAccessKey": "${secret:aws:key}"
  }
}
```

```json
{
  "name": "Claude Opus (Bedrock)",
  "provider": "Bedrock Explicit",
  "options": {
    "model": "anthropic.claude-opus-4-7"
  }
}
```
