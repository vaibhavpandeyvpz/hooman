---
title: Azure
description: Configure the azure provider — options, reasoning, and example configs.
---

Examples use [OS secret references](/hooman/guides/credentials/#use-secrets-in-configuration). Create the named entries first or substitute your own references.

Runtime provider id: `azure`. Uses the Vercel AI SDK `@ai-sdk/azure` provider to reach Azure OpenAI.

## Provider options

| Field                    | Type                     | Notes                                             |
| ------------------------ | ------------------------ | ------------------------------------------------- |
| `resourceName`           | string                   | Optional. Your Azure OpenAI resource name.        |
| `baseURL`                | string                   | Optional. Override the resource-derived endpoint. |
| `apiKey`                 | string                   | Optional (or set via environment).                |
| `headers`                | `Record<string, string>` | Optional. Extra HTTP headers.                     |
| `apiVersion`             | string                   | Optional. Azure OpenAI API version.               |
| `useDeploymentBasedUrls` | boolean                  | Optional. Use `/deployments/<name>` style URLs.   |

**Important:** set the LLM `model` field to your Azure **deployment name**, not the raw OpenAI model id.

## Reasoning

[Session effort](/hooman/guides/configuration/models/#reasoning-options) starts off. For a compatible deployment, Hooman sends the selected effort and requests automatic summaries.

## Example configs

```json
{
  "name": "Azure OpenAI",
  "provider": "azure",
  "options": {
    "resourceName": "my-resource",
    "apiKey": "${secret:azure:api-key}",
    "apiVersion": "2024-10-21"
  }
}
```

```json
{
  "name": "GPT-4o (Azure)",
  "provider": "Azure OpenAI",
  "options": {
    "model": "my-gpt-4o-deployment"
  },
  "default": true
}
```
