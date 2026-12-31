import {
  suggestionModes,
  suggestionLabels,
  suggestionDescriptions,
} from "../core/suggestions/settings.js";
import {
  modelGroups,
  modelTabs,
  modelRows,
  type ModelGroup,
} from "../core/voice/models.js";
import {
  connectionFields,
  extraProviders,
  providerLabel,
  supportsLlm,
} from "../core/models/connections.js";
import { renameVoiceProvider } from "../core/voice/types.js";
import { getCwd } from "../core/utils/cwd-context.js";
import { createMcpEditorConfig } from "../core/runtime-config.js";
import { mcpFileRestriction } from "../core/mcp/trust.js";
import type { MlxPromptCacheConfig } from "../core/models/types.js";
import {
  LOCAL_CONTEXT_TOKENS,
  LOCAL_MODEL_PRESETS,
} from "../core/models/local-presets.js";
import { DetailPanel } from "../chat/components/DetailPanel.js";
import { SettingsPath } from "./components/Chrome.js";
import { googleFields } from "../core/models/google-fields.js";
import { providerUses } from "../core/voice/presentation.js";
import { usesProvider } from "../core/transcription/config.js";
import { VoiceSettings, type VoiceDraft } from "./components/VoiceSettings.js";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { Box, Text, useApp, useInput } from "ink";
import {
  LlmProvider,
  type ConfigData,
  type NamedLlmConfig,
  type NamedProviderConfig,
} from "../core/config.js";
import { McpOAuthConfigSchema } from "../core/mcp/oauth/types.js";
import {
  McpTransportSchema,
  mcpOAuth,
  editMcpExtensions,
  type Sse,
  type Stdio,
  type StreamableHttp,
} from "../core/mcp/types.js";
import type { McpConfigScope } from "../core/mcp/config.js";
import type {
  SkillListEntry,
  SkillSearchResult,
} from "../core/skills/registry.js";
import { instructionsMdPath } from "../core/utils/paths.js";
import { BusyScreen } from "./components/BusyScreen.js";
import { Confirmation, MenuScreen } from "./components/MenuScreen.js";
import { PromptForm } from "./components/PromptForm.js";
import { openFileInEditor } from "./open-in-editor.js";
import type {
  ConfigureAppProps,
  MenuItem,
  Notice,
  PromptState,
  Screen,
} from "./types.js";
import {
  DEFAULT_INSTRUCTIONS,
  compactJson,
  folderNameForSkill,
  normalizeOptional,
  noticeColor,
  parseOptionalBoolean,
  parseNumber,
  maskSensitiveParamsForDisplay,
  parseStringArray,
  parseStringRecord,
  transportSummary,
  truncate,
} from "./utils.js";

const PROMPT_LABELS: Record<keyof ConfigData["prompts"], string> = {
  behaviour: "Behaviour",
  communication: "Communication",
  execution: "Execution",
  guardrails: "Guardrails",
};

type SearchProvider = ConfigData["search"]["provider"];
type LlmEntry = NamedLlmConfig;
type ProviderEntry = NamedProviderConfig;

const SEARCH_PROVIDER_LABELS: Record<SearchProvider, string> = {
  brave: "Brave",
  duckduckgo: "DuckDuckGo",
  exa: "Exa",
  firecrawl: "Firecrawl",
  litellm: "LiteLLM",
  serper: "Serper",
  tavily: "Tavily",
};

type McpDraftField = {
  key: string;
  label: string;
  placeholder?: string;
  note?: string;
};

const MCP_STDIO_FIELDS: McpDraftField[] = [
  { key: "name", label: "Server name", placeholder: "filesystem" },
  { key: "command", label: "Command", placeholder: "npx" },
  {
    key: "args",
    label: "Arguments",
    placeholder: '["-y", "@modelcontextprotocol/server-filesystem"]',
    note: "Provide a JSON array of strings, or leave as [].",
  },
  {
    key: "env",
    label: "Environment variables",
    placeholder: '{"API_KEY":"${secret:demo:token}"}',
    note: "Optional JSON object with string values.",
  },
  {
    key: "cwd",
    label: "Working directory",
    placeholder: "./path",
    note: "Optional path relative to Hooman’s working directory. Start with ./",
  },
];

const MCP_REMOTE_BASE_FIELDS: McpDraftField[] = [
  { key: "name", label: "Server name", placeholder: "my-remote-server" },
  { key: "url", label: "URL", placeholder: "https://example.com/mcp" },
  {
    key: "headers",
    label: "Headers",
    placeholder: '{"Authorization":"Bearer ${secret:demo:token}"}',
    note: "Optional JSON object with string values.",
  },
  {
    key: "oauthEnabled",
    label: "Enable OAuth",
    placeholder: "no",
    note: "Choose yes for servers that use OAuth 2.0/2.1 or dynamic client registration.",
  },
];

const MCP_REMOTE_OAUTH_FIELDS: McpDraftField[] = [
  { key: "clientId", label: "OAuth client ID", placeholder: "client-id" },
  {
    key: "clientSecret",
    label: "OAuth client secret",
    placeholder: "secret",
    note: "Stored in mcp.json only if you enter a value.",
  },
  { key: "scopes", label: "OAuth scopes", placeholder: '["read","write"]' },
  {
    key: "audiences",
    label: "OAuth audiences",
    placeholder: '["https://api.example.com"]',
  },
  {
    key: "callbackPort",
    label: "OAuth callback port",
    placeholder: "19876",
  },
  {
    key: "redirectUri",
    label: "OAuth redirect URI",
    placeholder: "http://127.0.0.1:19876/mcp/oauth/callback",
  },
  {
    key: "issuer",
    label: "OAuth issuer",
    placeholder: "https://auth.example.com",
  },
  {
    key: "authorizationUrl",
    label: "OAuth authorization URL override",
    placeholder: "https://auth.example.com/authorize",
  },
  {
    key: "tokenUrl",
    label: "OAuth token URL override",
    placeholder: "https://auth.example.com/token",
  },
  {
    key: "registrationUrl",
    label: "OAuth registration URL override",
    placeholder: "https://auth.example.com/register",
  },
  {
    key: "tokenParamName",
    label: "OAuth token param name",
    placeholder: "access_token",
  },
];

function isTruthyToggle(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized !== undefined
    ? ["y", "yes", "true", "1", "on"].includes(normalized)
    : false;
}

function formatDraftFieldValue(
  field: McpDraftField,
  value: string | undefined,
): string {
  const normalized = value ?? "";
  if (!normalized.trim()) {
    return "not set";
  }
  if (
    field.key === "clientSecret" ||
    field.key === "clientId" ||
    field.key === "env" ||
    field.key === "headers"
  ) {
    return "[REDACTED]";
  }
  return truncate(normalized, 44);
}

type McpAuthStatus =
  "unsupported" | "authenticated" | "expired" | "unauthenticated";

const SUPPORTED_PROVIDER_TYPES = [
  LlmProvider.Anthropic,
  LlmProvider.Azure,
  LlmProvider.Bedrock,
  LlmProvider.Google,
  LlmProvider.Groq,
  LlmProvider.LlamaCpp,
  LlmProvider.Minimax,
  LlmProvider.Mlx,
  LlmProvider.Moonshot,
  LlmProvider.Ollama,
  LlmProvider.OpenAI,
  LlmProvider.OpenRouter,
  LlmProvider.Xai,
  ...extraProviders,
] as const;

const DEFAULT_MODEL_BY_PROVIDER: Record<LlmProvider, string> = {
  [LlmProvider.Anthropic]: "claude-sonnet-4-6",
  [LlmProvider.Azure]: "gpt-5.4-mini",
  [LlmProvider.Bedrock]: "anthropic.claude-sonnet-4-6",
  [LlmProvider.Google]: "gemini-3.5-flash",
  [LlmProvider.Groq]: "openai/gpt-oss-20b",
  [LlmProvider.LlamaCpp]: LOCAL_MODEL_PRESETS["llama-cpp"][0].id,
  [LlmProvider.Minimax]: "MiniMax-M3",
  [LlmProvider.Mlx]: LOCAL_MODEL_PRESETS.mlx[0].id,
  [LlmProvider.Moonshot]: "kimi-k2.7-code",
  [LlmProvider.Ollama]: "gemma4:e4b",
  [LlmProvider.OpenAI]: "gpt-5.5",
  [LlmProvider.OpenRouter]: "google/gemma-4-26b-a4b-it:free",
  [LlmProvider.Xai]: "grok-4.3",
};

function defaultModelForProviderType(provider: LlmProvider): string {
  return DEFAULT_MODEL_BY_PROVIDER[provider];
}

function providerOptionsTemplate(
  provider: (typeof SUPPORTED_PROVIDER_TYPES)[number],
): Record<string, unknown> {
  return provider === LlmProvider.Bedrock ? { region: "us-west-2" } : {};
}

type TypedFieldKind =
  | "string"
  | "stringRecord"
  | "optionalBoolean"
  | "optionalNumber"
  | "optionalInteger"
  | "bedrockCredentials"
  | "openaiApi"
  | "promptCache";

type TypedFieldDefinition = {
  key: string;
  label: string;
  kind: TypedFieldKind;
  placeholder?: string;
  note?: string;
  sensitive?: boolean;
};

const PROVIDER_FIELD_DEFINITIONS: Record<
  (typeof SUPPORTED_PROVIDER_TYPES)[number],
  TypedFieldDefinition[]
> = {
  ...connectionFields,
  [LlmProvider.Anthropic]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "sk-ant-...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://api.anthropic.com",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
  ],
  [LlmProvider.Azure]: [
    {
      key: "resourceName",
      label: "Resource name",
      kind: "string",
      placeholder: "your-resource-name",
      note: "Used to build the Azure OpenAI base URL when `baseURL` is not set.",
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://your-resource-name.openai.azure.com/openai",
      note: "Optional override for the Azure OpenAI endpoint prefix. When set, it takes precedence over `resourceName`.",
    },
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
    {
      key: "apiVersion",
      label: "API version",
      kind: "string",
      placeholder: "preview",
      note: "Leave blank to use the AI SDK default API version.",
    },
    {
      key: "useDeploymentBasedUrls",
      label: "Deployment-based URLs",
      kind: "optionalBoolean",
      placeholder: "false",
      note: "Toggle between yes and no. Leave unset to use the AI SDK default.",
    },
  ],
  [LlmProvider.Bedrock]: [
    {
      key: "region",
      label: "Region",
      kind: "string",
      placeholder: "us-west-2",
    },
    {
      key: "credentials",
      label: "Static credentials",
      kind: "bedrockCredentials",
      note: "Set both access key ID and secret access key together, or leave blank to rely on the AWS default credential chain.",
    },
    {
      key: "sessionToken",
      label: "Session token",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
  ],
  [LlmProvider.Google]: [
    ...googleFields,
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
  ],
  [LlmProvider.Groq]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "gsk_...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://api.groq.com/openai/v1",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
  ],
  [LlmProvider.LlamaCpp]: [
    {
      key: "hfToken",
      label: "Hugging Face token",
      kind: "string",
      placeholder: "hf_...",
      sensitive: true,
      note: "Optional; used to download gated/private GGUF repos from the Hugging Face Hub. Falls back to the HF_TOKEN env var.",
    },
    {
      key: "context",
      label: "Context size",
      kind: "optionalInteger",
      placeholder: String(LOCAL_CONTEXT_TOKENS),
      note: "Context size in tokens (per-LLM `context` overrides this). Leave blank to let node-llama-cpp adapt it to the model and available memory.",
    },
    {
      key: "gpuLayers",
      label: "GPU layers",
      kind: "optionalInteger",
      placeholder: "99",
      note: "Set 0 for CPU or leave blank for automatic placement.",
    },
    {
      key: "flashAttention",
      label: "Flash attention",
      kind: "optionalBoolean",
      placeholder: "true",
      note: "Leave blank for automatic selection.",
    },
    {
      key: "promptCache",
      label: "Prompt cache",
      kind: "optionalBoolean",
      placeholder: "false",
      note: "Set true to reuse prompts in memory and save project-local KV snapshots on disk. Leave blank or set false to disable both.",
    },
  ],
  [LlmProvider.Minimax]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
  ],
  [LlmProvider.Mlx]: [
    {
      key: "hfToken",
      label: "Hugging Face token",
      kind: "string",
      placeholder: "hf_...",
      sensitive: true,
      note: "Optional; used to download gated/private MLX repos from the Hugging Face Hub. Falls back to the HF_TOKEN env var.",
    },
    {
      key: "context",
      label: "Context size",
      kind: "optionalInteger",
      placeholder: String(LOCAL_CONTEXT_TOKENS),
      note: "Declared context window in tokens for the context-usage gauge (per-LLM `context` overrides this). MLX allocates KV state dynamically, so this doesn't size an allocation.",
    },
    {
      key: "promptCache",
      label: "Prompt cache",
      kind: "promptCache",
      note: "Reuse KV state from mlex's internal prompt-cache pool (prefix matching against previous calls), applied when the model loads. Unset, null, or false disables caching entirely; enabling it (with or without overriding mlex's own sizing defaults: 16 entries, 300s TTL, 8-token minimum) turns it on.",
    },
  ],
  [LlmProvider.Moonshot]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://api.moonshot.ai/v1",
      note: "Leave blank to use the default Moonshot API base URL.",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
  ],
  [LlmProvider.Ollama]: [
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "http://127.0.0.1:11434",
    },
  ],
  [LlmProvider.OpenAI]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "sk-...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://api.openai.com/v1",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
    {
      key: "api",
      label: "API",
      kind: "openaiApi",
      placeholder: "responses",
      note: 'Allowed: "responses" (default, supports thought summaries) or "chat" (for OpenAI-compatible endpoints without the Responses API).',
    },
  ],
  [LlmProvider.OpenRouter]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "sk-or-...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://openrouter.ai/api/v1",
      note: "Leave blank to use the default OpenRouter API base URL.",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"HTTP-Referer":"https://example.com","X-Title":"Hooman"}',
      note: "Optional extra headers such as attribution metadata for OpenRouter.",
    },
  ],
  [LlmProvider.Xai]: [
    {
      key: "apiKey",
      label: "API key",
      kind: "string",
      placeholder: "...",
      sensitive: true,
    },
    {
      key: "baseURL",
      label: "Base URL",
      kind: "string",
      placeholder: "https://api.x.ai/v1",
    },
    {
      key: "headers",
      label: "Headers",
      kind: "stringRecord",
      placeholder: '{"x-my-header":"value"}',
    },
  ],
};

const LLM_FIELD_DEFINITIONS: TypedFieldDefinition[] = [
  {
    key: "temperature",
    label: "Temperature",
    kind: "optionalNumber",
    placeholder: "0.7",
    note: "Leave blank to clear.",
  },
  {
    key: "topP",
    label: "Top P",
    kind: "optionalNumber",
    placeholder: "0.95",
    note: "Leave blank to clear.",
  },
  {
    key: "maxTokens",
    label: "Max tokens",
    kind: "optionalInteger",
    placeholder: "4096",
    note: "Leave blank to clear.",
  },
  {
    key: "context",
    label: "Context size",
    kind: "optionalInteger",
    placeholder: String(LOCAL_CONTEXT_TOKENS),
    note: "Context size in tokens; only honored by the local llama-cpp and mlx providers (overrides their provider-level `context`). Leave blank to clear.",
  },
];

const LLM_METADATA_FIELD_DEFINITIONS: TypedFieldDefinition[] = [
  {
    key: "metadataName",
    label: "Metadata model name",
    kind: "string",
    placeholder: "openai/gpt-5-mini",
    note: "Optional override for models.dev lookup; leave blank to remove metadata.",
  },
  {
    key: "metadataContext",
    label: "Metadata context size",
    kind: "optionalInteger",
    placeholder: String(LOCAL_CONTEXT_TOKENS),
  },
  {
    key: "metadataCostInput",
    label: "Metadata input cost / 1M",
    kind: "optionalNumber",
    placeholder: "0.25",
  },
  {
    key: "metadataCostCache",
    label: "Metadata cache cost / 1M",
    kind: "optionalNumber",
    placeholder: "0.025",
  },
  {
    key: "metadataCostOutput",
    label: "Metadata output cost / 1M",
    kind: "optionalNumber",
    placeholder: "2",
  },
  {
    key: "metadataModalityText",
    label: "Metadata modality: text",
    kind: "optionalBoolean",
    placeholder: "true",
  },
  {
    key: "metadataModalityImage",
    label: "Metadata modality: image",
    kind: "optionalBoolean",
    placeholder: "false",
  },
  {
    key: "metadataModalityPdf",
    label: "Metadata modality: pdf",
    kind: "optionalBoolean",
    placeholder: "false",
  },
  {
    key: "metadataModalityAudio",
    label: "Metadata modality: audio",
    kind: "optionalBoolean",
    placeholder: "false",
  },
  {
    key: "metadataModalityVideo",
    label: "Metadata modality: video",
    kind: "optionalBoolean",
    placeholder: "false",
  },
];

function formatTypedFieldValue(
  definition: TypedFieldDefinition,
  value: unknown,
): string {
  if (value === undefined) {
    return "not set";
  }
  if (definition.sensitive) {
    return "[REDACTED]";
  }
  if (definition.kind === "bedrockCredentials") {
    return value ? "[REDACTED]" : "not set";
  }
  if (definition.kind === "stringRecord") {
    return "[REDACTED]";
  }
  return truncate(String(value), 44);
}

function buildLlmMetadataFromFields(fields: Record<string, string>) {
  const name = normalizeOptional(fields.metadataName ?? "");
  const context = parseTypedFieldValue(
    fields.metadataContext ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[1]!,
  ) as number | undefined;
  const inputCost = parseTypedFieldValue(
    fields.metadataCostInput ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[2]!,
  ) as number | undefined;
  const cacheCost = parseTypedFieldValue(
    fields.metadataCostCache ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[3]!,
  ) as number | undefined;
  const outputCost = parseTypedFieldValue(
    fields.metadataCostOutput ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[4]!,
  ) as number | undefined;
  const text = parseTypedFieldValue(
    fields.metadataModalityText ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[5]!,
  ) as boolean | undefined;
  const image = parseTypedFieldValue(
    fields.metadataModalityImage ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[6]!,
  ) as boolean | undefined;
  const pdf = parseTypedFieldValue(
    fields.metadataModalityPdf ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[7]!,
  ) as boolean | undefined;
  const audio = parseTypedFieldValue(
    fields.metadataModalityAudio ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[8]!,
  ) as boolean | undefined;
  const video = parseTypedFieldValue(
    fields.metadataModalityVideo ?? "",
    LLM_METADATA_FIELD_DEFINITIONS[9]!,
  ) as boolean | undefined;

  if (
    (inputCost !== undefined ||
      cacheCost !== undefined ||
      outputCost !== undefined) &&
    (inputCost === undefined || outputCost === undefined)
  ) {
    throw new Error(
      'Metadata costs require both "Metadata input cost / 1M" and "Metadata output cost / 1M".',
    );
  }

  if (!name) {
    return undefined;
  }

  const metadata: NonNullable<LlmEntry["metadata"]> = { name };
  if (context !== undefined) {
    metadata.context = context;
  }
  if (inputCost !== undefined && outputCost !== undefined) {
    metadata.costs = {
      "input/m": inputCost,
      ...(cacheCost !== undefined ? { "cache/m": cacheCost } : {}),
      "output/m": outputCost,
    };
  }
  if (
    text !== undefined ||
    image !== undefined ||
    pdf !== undefined ||
    audio !== undefined ||
    video !== undefined
  ) {
    metadata.modality = {
      ...(text !== undefined ? { text } : {}),
      ...(image !== undefined ? { image } : {}),
      ...(pdf !== undefined ? { pdf } : {}),
      ...(audio !== undefined ? { audio } : {}),
      ...(video !== undefined ? { video } : {}),
    };
  }
  return metadata;
}

function parseTypedFieldValue(
  input: string,
  definition: TypedFieldDefinition,
): unknown {
  switch (definition.kind) {
    case "string":
      return normalizeOptional(input);
    case "stringRecord":
      return parseStringRecord(input, definition.label);
    case "optionalBoolean":
      return parseOptionalBoolean(input, definition.label);
    case "optionalNumber":
      return normalizeOptional(input) === undefined
        ? undefined
        : parseNumber(input, definition.label);
    case "optionalInteger":
      return normalizeOptional(input) === undefined
        ? undefined
        : parseNumber(input, definition.label, {
            integer: true,
            min: definition.key === "gpuLayers" ? 0 : 1,
          });
    case "bedrockCredentials":
      return undefined;
    case "openaiApi": {
      const value = normalizeOptional(input);
      if (value === undefined) {
        return undefined;
      }
      if (value === "chat" || value === "responses") {
        return value;
      }
      throw new Error(`${definition.label} must be "chat" or "responses".`);
    }
    case "promptCache":
      // Edited via a dedicated screen (config-provider-prompt-cache), never
      // through the generic promptValue path.
      return undefined;
  }
}

/** Label suffix for the mlx `promptCache` provider field row. */
function formatPromptCacheSummary(value: unknown): string {
  if (value === undefined || value === null || value === false) {
    return "disabled";
  }
  const config = value as MlxPromptCacheConfig;
  const overrides: string[] = [];
  if (config.maxEntries !== undefined) {
    overrides.push(`maxEntries=${config.maxEntries}`);
  }
  if (config.ttl !== undefined) {
    overrides.push(`ttl=${config.ttl}s`);
  }
  if (config.maxBytes !== undefined)
    overrides.push(`maxBytes=${config.maxBytes}`);
  if (config.persist) overrides.push("disk");
  if (config.minTokens !== undefined) {
    overrides.push(`minTokens=${config.minTokens}`);
  }
  return overrides.length > 0 ? `enabled (${overrides.join(", ")})` : "enabled";
}

/** On/off display for tool rows (`Tool • Yes` / `Tool • No`). */
const yesNo = (on: boolean): string => (on ? "Yes" : "No");

function formatMcpScope(scope: McpConfigScope): string {
  return scope === "global" ? "global" : "project";
}

function formatMcpWriteTargetLabel(path: string): string {
  return truncate(path, 72);
}

function formatMcpDeleteDescription(
  name: string,
  sourcePath: string,
  scope: McpConfigScope,
): string {
  return `Remove "${name}" from ${formatMcpScope(scope)} mcp.json (${truncate(sourcePath, 64)})? This cannot be undone from here.`;
}

function formatConfigureError(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    if (!issue) {
      return "Invalid value.";
    }
    const path = issue.path.map(String).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export function ConfigureApp({
  config,
  mcpConfig: runtimeMcpConfig,
  mcpManager,
  skills,
  onExit,
}: ConfigureAppProps): React.JSX.Element {
  const { exit } = useApp();
  const [mcpConfig, setMcpConfig] = useState(runtimeMcpConfig);
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [mcpDraft, setMcpDraft] = useState<Record<string, string> | null>(null);
  const [replaceProvider, setReplaceProvider] = useState<string>();
  const [providerDraft, setProviderDraft] = useState<Record<
    string,
    string
  > | null>(null);
  const [providerDraftType, setProviderDraftType] = useState<
    (typeof SUPPORTED_PROVIDER_TYPES)[number] | null
  >(null);
  const [llmDraft, setLlmDraft] = useState<Record<string, string> | null>(null);
  const [installedSkills, setInstalledSkills] = useState<SkillListEntry[]>([]);
  const [skillPreview, setSkillPreview] = useState<
    SkillListEntry | SkillSearchResult | null
  >(null);
  const [searchResults, setSearchResults] = useState<SkillSearchResult[]>([]);
  const [mcpAuthStatuses, setMcpAuthStatuses] = useState<
    Record<string, McpAuthStatus>
  >({});

  const refresh = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);

  const handleActionError = useCallback((error: unknown) => {
    setNotice({
      kind: "error",
      text: formatConfigureError(error),
    });
  }, []);

  const runTask = useCallback(
    async (label: string, task: () => Promise<void>) => {
      setBusyMessage(label);
      try {
        await task();
      } catch (error) {
        handleActionError(error);
      } finally {
        setBusyMessage(null);
      }
    },
    [handleActionError],
  );

  const refreshSkills = useCallback(
    async (label: string = "Loading installed skills...") => {
      await runTask(label, async () => {
        const next = await skills.list();
        setInstalledSkills(next);
      });
    },
    [runTask, skills],
  );

  useEffect(() => {
    void refreshSkills();
  }, [refreshSkills]);

  useEffect(() => {
    let cancelled = false;
    const loadStatuses = async () => {
      try {
        const rows = await mcpManager.listAuthStatuses();
        if (cancelled) {
          return;
        }
        setMcpAuthStatuses(
          Object.fromEntries(rows.map((row) => [row.name, row.status])),
        );
      } catch {
        if (!cancelled) {
          setMcpAuthStatuses({});
        }
      }
    };
    void loadStatuses();
    return () => {
      cancelled = true;
    };
  }, [mcpManager, revision]);

  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null);
  const expansion = useState(false);
  const [, setExpanded] = expansion;
  useEffect(() => {
    if (
      screen.kind === "config-llms" ||
      (screen.kind === "config-voice" && !voiceDraft)
    )
      setExpanded(false);
  }, [screen.kind, voiceDraft, setExpanded]);
  const configData = useMemo(
    () =>
      ({
        name: config.name,
        providers: config.providers,
        llms: config.llms,
        voice: config.voice,
        transcriptions: config.transcriptions,
        search: config.search,
        prompts: config.prompts,
        tools: config.tools,
        compaction: config.compaction,
        reasoning: config.reasoning,
        suggestions: config.suggestions,
        daemon: config.daemon,
      }) satisfies ConfigData,
    [config, revision],
  );

  const defaultLlm =
    configData.llms.find((m) => m.default) ?? configData.llms[0]!;

  const mcpServers = useMemo(
    () => mcpConfig.listWithSources(),
    [mcpConfig, revision],
  );

  useInput(
    (input, key) => {
      if (key.ctrl && input.toLowerCase() === "c") {
        onExit();
        exit();
        return;
      }
      if (!key.escape || busyMessage) {
        return;
      }
      if (prompt) {
        prompt.onCancel?.();
        setPrompt(null);
        return;
      }
      if (
        screen.kind === "mcp-stdio-edit" ||
        screen.kind === "mcp-remote-edit"
      ) {
        setMcpDraft(null);
        setScreen({ kind: "mcp" });
        return;
      }
      if (screen.kind === "config-voice") {
        if (voiceDraft?.choosing || voiceDraft?.removing)
          setVoiceDraft({
            model: voiceDraft.model,
            original: voiceDraft.original,
          });
        else if (voiceDraft) setVoiceDraft(null);
        else if (screen.page && screen.page in modelGroups)
          setScreen({ kind: "config" });
        else if (screen.page) setScreen({ kind: "config-voice" });
        else setScreen({ kind: "home" });
        return;
      }
      if (screen.kind === "config-provider-create") {
        setProviderDraft(null);
        setProviderDraftType(null);
        setScreen({ kind: "config-providers" });
        return;
      }
      if (screen.kind === "config-provider-create-type") {
        setScreen({ kind: "config-provider-create" });
        return;
      }
      if (screen.kind === "config-llm-create") {
        setLlmDraft(null);
        setScreen({ kind: "config-llms" });
        return;
      }
      if (screen.kind === "config-llm-create-provider") {
        setScreen({ kind: "config-llm-create" });
        return;
      }
      if (
        screen.kind === "mcp-delete-confirm" ||
        screen.kind === "mcp-save-target"
      ) {
        setScreen({ kind: "mcp" });
        return;
      }
      if (
        screen.kind === "skills-delete-confirm" ||
        screen.kind === "skills-search-results"
      ) {
        setScreen({ kind: "skills" });
        return;
      }
      if (screen.kind === "config-llm-edit") {
        setScreen({ kind: "config-llms" });
        return;
      }
      if (
        screen.kind === "config-llm-delete-confirm" ||
        screen.kind === "config-llm-provider"
      ) {
        setScreen({ kind: "config-llm-edit", name: screen.name });
        return;
      }
      if (screen.kind === "config-provider-delete-confirm") {
        setScreen({ kind: "config-provider-edit", name: screen.name });
        return;
      }
      if (
        screen.kind === "config-provider-type" ||
        screen.kind === "config-provider-openai-api" ||
        screen.kind === "config-provider-prompt-cache"
      ) {
        setScreen({ kind: "config-provider-edit", name: screen.name });
        return;
      }
      if (screen.kind === "config-provider-edit") {
        setScreen({ kind: "config-providers" });
        return;
      }
      if (screen.kind === "config-providers" || screen.kind === "config-llms") {
        setScreen({ kind: "config" });
        return;
      }
      if (screen.kind === "config-suggestions") {
        setScreen({ kind: "config-general" });
        return;
      }
      if (screen.kind !== "home") {
        setScreen({ kind: "home" });
        return;
      }
      onExit();
      exit();
    },
    { isActive: !skillPreview },
  );

  const setSuccess = useCallback((text: string) => {
    setNotice({ kind: "success", text });
  }, []);

  const setError = useCallback((text: string) => {
    setNotice({ kind: "error", text });
  }, []);

  const authenticateMcpServer = useCallback(
    async (name: string) => {
      await runTask(`Authenticating MCP server "${name}"...`, async () => {
        await mcpManager.authenticate(name);
        refresh();
        setSuccess(`Authenticated MCP server "${name}".`);
      });
    },
    [mcpManager, refresh, runTask, setSuccess],
  );

  const logoutMcpServer = useCallback(
    async (name: string) => {
      await runTask(`Logging out MCP server "${name}"...`, async () => {
        await mcpManager.logout(name);
        refresh();
        setSuccess(`Cleared OAuth credentials for "${name}".`);
      });
    },
    [mcpManager, refresh, runTask, setSuccess],
  );

  const updateConfig = useCallback(
    (partial: Partial<ConfigData>, message: string) => {
      const result = config.tryUpdate(partial);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      refresh();
      setSuccess(message);
      return true;
    },
    [config, refresh, setError, setSuccess],
  );

  const patchLlm = useCallback(
    (name: string, patch: Record<string, unknown>) =>
      config.llms.map((m) =>
        m.name === name
          ? {
              ...m,
              options: {
                ...(m.options as Record<string, unknown>),
                ...patch,
              } as LlmEntry["options"],
            }
          : m,
      ) as ConfigData["llms"],
    [config],
  );

  const renameLlm = useCallback(
    (oldName: string, newName: string) =>
      config.llms.map((m) =>
        m.name === oldName ? { ...m, name: newName } : m,
      ),
    [config],
  );

  const setDefaultLlm = useCallback(
    (name: string) =>
      config.llms.map((m) => ({ ...m, default: m.name === name })),
    [config],
  );

  const addLlmEntry = useCallback(
    (entry: LlmEntry) => [...config.llms, entry] as ConfigData["llms"],
    [config],
  );

  const addProviderEntry = useCallback(
    (entry: ProviderEntry) =>
      [...config.providers, entry] as ConfigData["providers"],
    [config],
  );

  const removeLlm = useCallback(
    (name: string) => config.llms.filter((m) => m.name !== name),
    [config],
  );

  const patchProvider = useCallback(
    (name: string, patch: Record<string, unknown>) =>
      config.providers.map((provider) =>
        provider.name === name
          ? {
              ...provider,
              options: {
                ...(provider.options as Record<string, unknown>),
                ...patch,
              } as ProviderEntry["options"],
            }
          : provider,
      ) as ConfigData["providers"],
    [config],
  );

  const renameProvider = useCallback(
    (oldName: string, newName: string) => ({
      providers: config.providers.map((provider) =>
        provider.name === oldName ? { ...provider, name: newName } : provider,
      ),
      voice: renameVoiceProvider(config.voice, oldName, newName),
      transcriptions: config.transcriptions?.map((m) =>
        usesProvider(m, oldName) ? { ...m, provider: newName } : m,
      ),
      llms: config.llms.map((llm) =>
        llm.provider === oldName
          ? {
              ...llm,
              provider: newName,
            }
          : llm,
      ),
    }),
    [config],
  );

  const removeProvider = useCallback(
    (name: string) =>
      config.providers.filter((provider) => provider.name !== name),
    [config],
  );

  const updateProviderDraftField = useCallback((key: string, value: string) => {
    setProviderDraft((current) =>
      current ? { ...current, [key]: value } : current,
    );
  }, []);

  const updateLlmDraftField = useCallback((key: string, value: string) => {
    setLlmDraft((current) =>
      current ? { ...current, [key]: value } : current,
    );
  }, []);

  const promptValue = useCallback((state: PromptState) => {
    setPrompt(state);
  }, []);

  const handlePromptSubmit = useCallback(
    async (value: string) => {
      if (!prompt) {
        return;
      }
      try {
        await prompt.onSubmit(value);
      } catch (error) {
        handleActionError(error);
      }
    },
    [handleActionError, prompt],
  );

  const persistMcpTransport = useCallback(
    (
      currentName: string | undefined,
      nextName: string,
      transport: Stdio | StreamableHttp | Sse,
      targetPath?: string,
    ) => {
      if (!nextName) {
        throw new Error("Server name is required.");
      }
      if (!currentName) {
        if (!targetPath) {
          throw new Error("Save target is required for a new MCP server.");
        }
        mcpConfig.addToPath(targetPath, nextName, transport);
        setSuccess(`Added MCP server "${nextName}".`);
      } else {
        const currentEntry = mcpConfig.getEntry(currentName);
        if (!currentEntry) {
          throw new Error(`MCP server "${currentName}" does not exist.`);
        }
        transport.extensions = editMcpExtensions(
          currentEntry.transport,
          mcpOAuth(transport),
        );
        if (currentName === nextName) {
          mcpConfig.updateInPath(
            currentEntry.sourcePath,
            currentName,
            transport,
          );
          setSuccess(`Updated MCP server "${currentName}".`);
        } else {
          mcpConfig.renameInPath(
            currentEntry.sourcePath,
            currentName,
            nextName,
            transport,
          );
          setSuccess(`Renamed MCP server "${currentName}" to "${nextName}".`);
        }
      }
      setMcpDraft(null);
      setScreen({ kind: "mcp" });
      refresh();
    },
    [mcpConfig, refresh, setSuccess],
  );

  const openMcpStdioEditor = useCallback(
    (currentName?: string, initial?: Stdio) => {
      setMcpDraft({
        name: currentName ?? "",
        command: initial?.command ?? "",
        args: compactJson(initial?.args ?? []),
        env: initial?.env ? compactJson(initial.env) : "",
        cwd: initial?.cwd ?? "",
      });
      setScreen({ kind: "mcp-stdio-edit", originalName: currentName });
    },
    [],
  );

  const openMcpRemoteEditor = useCallback(
    (
      type: StreamableHttp["type"] | Sse["type"],
      currentName?: string,
      initial?: StreamableHttp | Sse,
    ) => {
      const oauth = mcpOAuth(initial);
      setMcpDraft({
        name: currentName ?? "",
        url: initial?.url ?? "",
        headers: initial?.headers ? compactJson(initial.headers) : "",
        oauthEnabled: oauth ? "yes" : "no",
        clientId: oauth?.clientId ?? "",
        clientSecret: oauth?.clientSecret ?? "",
        scopes: oauth?.scopes ? compactJson(oauth.scopes) : "",
        audiences: oauth?.audiences ? compactJson(oauth.audiences) : "",
        callbackPort:
          oauth?.callbackPort !== undefined ? String(oauth.callbackPort) : "",
        redirectUri: oauth?.redirectUri ?? "",
        issuer: oauth?.issuer ?? "",
        authorizationUrl: oauth?.authorizationUrl ?? "",
        tokenUrl: oauth?.tokenUrl ?? "",
        registrationUrl: oauth?.registrationUrl ?? "",
        tokenParamName: oauth?.tokenParamName ?? "",
      });
      setScreen({
        kind: "mcp-remote-edit",
        transportType: type,
        originalName: currentName,
      });
    },
    [],
  );

  const updateMcpDraftField = useCallback((key: string, value: string) => {
    setMcpDraft((current) =>
      current ? { ...current, [key]: value } : current,
    );
  }, []);

  const editMcpDraftField = useCallback(
    (field: McpDraftField, initialValue: string) => {
      promptValue({
        title: `Update ${field.label}`,
        label: field.label,
        credential: ["clientSecret", "clientId", "env", "headers"].includes(
          field.key,
        ),
        initialValue,
        placeholder: field.placeholder,
        note: field.note,
        onSubmit: async (value) => {
          if (
            field.key === "cwd" &&
            value.trim() &&
            !value.trim().startsWith("./")
          )
            throw new Error("Start the path with ./ or leave it blank.");
          updateMcpDraftField(field.key, value);
          setPrompt(null);
        },
      });
    },
    [promptValue, updateMcpDraftField],
  );

  const editProviderDraftField = useCallback(
    (definition: TypedFieldDefinition, initialValue: string) => {
      promptValue({
        title: `Update ${definition.label}`,
        label: definition.label,
        credential: definition.sensitive || definition.kind === "stringRecord",
        initialValue,
        placeholder: definition.placeholder,
        note: definition.note,
        onSubmit: async (value) => {
          updateProviderDraftField(definition.key, value);
          setPrompt(null);
        },
      });
    },
    [promptValue, updateProviderDraftField],
  );

  const editLlmDraftField = useCallback(
    (label: string, key: string, initialValue: string, note?: string) => {
      promptValue({
        title: `Update ${label}`,
        label,
        initialValue,
        note,
        onSubmit: async (value) => {
          updateLlmDraftField(key, value);
          setPrompt(null);
        },
      });
    },
    [promptValue, updateLlmDraftField],
  );

  const buildMcpStdioDraft = useCallback(() => {
    const values = mcpDraft ?? {};
    const name = (values.name ?? "").trim();
    const command = (values.command ?? "").trim();
    if (!name) {
      throw new Error("Server name is required.");
    }
    if (!command) {
      throw new Error("Command is required.");
    }
    const args = parseStringArray(values.args ?? "", "Arguments");
    const env = parseStringRecord(values.env ?? "", "Environment variables");
    const cwd = normalizeOptional(values.cwd ?? "");
    const transport = McpTransportSchema.parse({
      type: "stdio",
      command,
      ...(args.length > 0 ? { args } : {}),
      ...(env && Object.keys(env).length > 0 ? { env } : {}),
      ...(cwd ? { cwd } : {}),
    }) as Stdio;
    return { name, transport };
  }, [mcpDraft]);

  const buildMcpRemoteDraft = useCallback(
    (transportType: StreamableHttp["type"] | Sse["type"]) => {
      const values = mcpDraft ?? {};
      const name = (values.name ?? "").trim();
      const url = (values.url ?? "").trim();
      if (!name) {
        throw new Error("Server name is required.");
      }
      if (!url) {
        throw new Error("URL is required.");
      }
      const headers = parseStringRecord(values.headers ?? "", "Headers");
      const oauthEnabled = parseOptionalBoolean(
        values.oauthEnabled ?? "",
        "Enable OAuth",
      );
      const scopes = parseStringArray(values.scopes ?? "", "OAuth scopes");
      const audiences = parseStringArray(
        values.audiences ?? "",
        "OAuth audiences",
      );
      const callbackPort =
        normalizeOptional(values.callbackPort ?? "") !== undefined
          ? parseNumber(values.callbackPort ?? "", "OAuth callback port", {
              integer: true,
              min: 1,
              max: 65535,
            })
          : undefined;
      const oauth = oauthEnabled
        ? McpOAuthConfigSchema.parse({
            enabled: true,
            ...(normalizeOptional(values.clientId ?? "")
              ? { clientId: normalizeOptional(values.clientId ?? "") }
              : {}),
            ...(normalizeOptional(values.clientSecret ?? "")
              ? { clientSecret: normalizeOptional(values.clientSecret ?? "") }
              : {}),
            ...(scopes.length > 0 ? { scopes } : {}),
            ...(audiences.length > 0 ? { audiences } : {}),
            ...(callbackPort !== undefined ? { callbackPort } : {}),
            ...(normalizeOptional(values.redirectUri ?? "")
              ? { redirectUri: normalizeOptional(values.redirectUri ?? "") }
              : {}),
            ...(normalizeOptional(values.issuer ?? "")
              ? { issuer: normalizeOptional(values.issuer ?? "") }
              : {}),
            ...(normalizeOptional(values.authorizationUrl ?? "")
              ? {
                  authorizationUrl: normalizeOptional(
                    values.authorizationUrl ?? "",
                  ),
                }
              : {}),
            ...(normalizeOptional(values.tokenUrl ?? "")
              ? { tokenUrl: normalizeOptional(values.tokenUrl ?? "") }
              : {}),
            ...(normalizeOptional(values.registrationUrl ?? "")
              ? {
                  registrationUrl: normalizeOptional(
                    values.registrationUrl ?? "",
                  ),
                }
              : {}),
            ...(normalizeOptional(values.tokenParamName ?? "")
              ? {
                  tokenParamName: normalizeOptional(
                    values.tokenParamName ?? "",
                  ),
                }
              : {}),
          })
        : undefined;
      const transport = McpTransportSchema.parse({
        type: transportType,
        url,
        ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
        extensions: editMcpExtensions(undefined, oauth),
      }) as StreamableHttp | Sse;
      return { name, transport };
    },
    [mcpDraft],
  );

  const saveMcpStdioDraft = useCallback(
    (originalName?: string) => {
      const { name, transport } = buildMcpStdioDraft();
      if (!originalName) {
        setScreen({ kind: "mcp-save-target", transportType: "stdio" });
        return;
      }
      persistMcpTransport(originalName, name, transport);
    },
    [buildMcpStdioDraft, persistMcpTransport],
  );

  const saveMcpRemoteDraft = useCallback(
    (
      transportType: StreamableHttp["type"] | Sse["type"],
      originalName?: string,
    ) => {
      const { name, transport } = buildMcpRemoteDraft(transportType);
      if (!originalName) {
        setScreen({ kind: "mcp-save-target", transportType });
        return;
      }
      persistMcpTransport(originalName, name, transport);
    },
    [buildMcpRemoteDraft, persistMcpTransport],
  );

  const llmSummary = useCallback(
    (entry: LlmEntry): string => {
      const compactModelId = (model: string): string => {
        if (model.length <= 23) {
          return model;
        }
        return `${model.slice(0, 10)}...${model.slice(-10)}`;
      };
      const resolved = config.resolveLlm(entry.name);
      if (!resolved) {
        return `${entry.provider}/${compactModelId(entry.options.model)}`;
      }
      return `${entry.provider} -> ${resolved.provider}/${compactModelId(resolved.llmOptions.model)}`;
    },
    [config],
  );

  const providerUsage = (name: string) =>
    providerUses(name, config.llms, config.transcriptions, config.voice);

  const renderHome = () => {
    const items: MenuItem[] = [
      {
        section: "Preferences",
        label: "General",
        summary: "Name, prompts and tools",
        value: () => setScreen({ kind: "config-general" }),
      },
      {
        section: "Preferences",
        label: "Instructions",
        summary: "Edit instructions.md",
        value: () => {
          try {
            const path = instructionsMdPath();
            const current = existsSync(path)
              ? readFileSync(path, "utf8")
              : DEFAULT_INSTRUCTIONS;
            const next = openFileInEditor(path, current).trim();
            if (!next) {
              throw new Error("instructions.md cannot be empty.");
            }
            writeFileSync(path, `${next}\n`, "utf8");
            setSuccess("Updated instructions.md.");
          } catch (error) {
            handleActionError(error);
          }
        },
      },
      {
        section: "AI and voice",
        label: "Models",
        summary: defaultLlm?.name ?? "Choose a model",
        value: () => setScreen({ kind: "config" }),
      },
      {
        section: "AI and voice",
        label: "Voice",
        summary: "Spoken replies · Window sharing",
        value: () => setScreen({ kind: "config-voice" }),
      },
      {
        section: "Integrations",
        label: "MCP servers",
        summary: mcpServers.length + " configured",
        value: () => {
          setMcpConfig(createMcpEditorConfig(getCwd()));
          setScreen({ kind: "mcp" });
        },
      },
      {
        section: "Integrations",
        label: "Skills",
        summary: installedSkills.length + " installed",
        value: () => setScreen({ kind: "skills" }),
      },
      {
        label: "Back",
        value: () => {
          onExit();
          exit();
        },
      },
    ];
    return (
      <MenuScreen
        title={configData.name + " · Settings"}
        items={items}
        footerHint="↑↓ Move · Enter Select · Esc Exit"
        onActionError={handleActionError}
      />
    );
  };

  const renderGeneralMenu = () => {
    const enabledPrompts = Object.values(configData.prompts).filter(
      Boolean,
    ).length;
    const totalPrompts = Object.keys(configData.prompts).length;
    const items: MenuItem[] = [
      {
        section: "Assistant",
        label: "Name",
        summary: configData.name,
        value: () =>
          promptValue({
            title: "Update app name",
            label: "Name",
            initialValue: configData.name,
            onSubmit: async (value) => {
              const next = value.trim();
              if (!next) {
                throw new Error("Name is required.");
              }
              if (updateConfig({ name: next }, "Updated app name.")) {
                setPrompt(null);
              }
            },
          }),
      },
      {
        section: "Assistant",
        label: "Prompts",
        summary: `${enabledPrompts}/${totalPrompts} enabled`,
        value: () => setScreen({ kind: "config-prompts" }),
      },
      {
        section: "Assistant",
        label: "Tools",
        summary: "Configure enabled tools",
        value: () => setScreen({ kind: "config-tools" }),
      },
      {
        section: "Conversation",
        label: "Compaction ratio",
        summary: String(configData.compaction.ratio),
        value: () =>
          promptValue({
            title: "Update compaction ratio",
            label: "Ratio",
            initialValue: String(configData.compaction.ratio),
            onSubmit: async (value) => {
              const ratio = parseNumber(value, "Compaction ratio", {
                min: 0,
                max: 1,
              });
              if (
                updateConfig(
                  {
                    compaction: {
                      ...config.compaction,
                      ratio,
                    },
                  },
                  "Updated compaction ratio.",
                )
              ) {
                setPrompt(null);
              }
            },
          }),
      },
      {
        section: "Conversation",
        label: "Compaction keep",
        summary: String(configData.compaction.keep),
        value: () =>
          promptValue({
            title: "Update compaction keep",
            label: "Keep",
            initialValue: String(configData.compaction.keep),
            onSubmit: async (value) => {
              const keep = parseNumber(value, "Compaction keep", {
                min: 0,
                integer: true,
              });
              if (
                updateConfig(
                  {
                    compaction: {
                      ...config.compaction,
                      keep,
                    },
                  },
                  "Updated compaction keep.",
                )
              ) {
                setPrompt(null);
              }
            },
          }),
      },
      {
        key: "prompt-suggestions",
        section: "Conversation",
        label: "Prompt suggestions",
        summary: suggestionLabels[configData.suggestions],
        detail:
          "Suggest a follow-up after each reply. Tab accepts it for editing.",
        value: () => setScreen({ kind: "config-suggestions" }),
      },
      {
        key: "reasoning-display",
        section: "Conversation",
        label: "Thought display (CLI only)",
        summary: configData.reasoning,
        value: () => {
          const next =
            configData.reasoning === "collapsed" ? "full" : "collapsed";
          updateConfig(
            { reasoning: next },
            `Set CLI thought display to "${next}".`,
          );
        },
      },
      {
        label: "Back",
        value: () => setScreen({ kind: "home" }),
      },
    ];

    return (
      <MenuScreen
        title="General"
        description="Manage app-wide settings loaded from ~/.hooman/config.json."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderConfigMenu = () => {
    const items: MenuItem[] = [
      {
        label: modelTabs.providers,
        summary: config.providers.length + " configured",
        value: () => setScreen({ kind: "config-providers" }),
      },
      {
        label: modelTabs.llm,
        summary:
          config.llms.length + " configured · Default " + defaultLlm.name,
        value: () => setScreen({ kind: "config-llms" }),
      },
      ...(Object.keys(modelGroups) as ModelGroup[]).map((page) => {
        const rows = modelRows(page, config);
        return {
          label: modelGroups[page],
          summary:
            (page === "decisions" && !config.voice.decision ? "Off · " : "") +
            rows.length +
            " configured" +
            (rows.length
              ? " · Default " + rows.find((r) => r.active)?.draft.name
              : ""),
          value: () => setScreen({ kind: "config-voice", page }),
        };
      }),
      {
        label: "Back",
        value: () => setScreen({ kind: "home" }),
      },
    ];

    return (
      <MenuScreen
        title="Models"
        description="Save a provider once, then choose a default model for each use."
        items={items}
      />
    );
  };

  const renderToolsConfigMenu = () => {
    const items: MenuItem[] = [
      {
        label: `Search tool • ${yesNo(configData.search.enabled)} • ${SEARCH_PROVIDER_LABELS[configData.search.provider]}`,
        value: () => setScreen({ kind: "config-search" }),
      },
      {
        label: "Todo tool",
        checked: configData.tools.todo.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  todo: {
                    enabled: !configData.tools.todo.enabled,
                  },
                },
              },
              `Todo tool ${configData.tools.todo.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Fetch tool",
        checked: configData.tools.fetch.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  fetch: {
                    enabled: !configData.tools.fetch.enabled,
                  },
                },
              },
              `Fetch tool ${configData.tools.fetch.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Filesystem tool",
        checked: configData.tools.filesystem.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  filesystem: {
                    enabled: !configData.tools.filesystem.enabled,
                  },
                },
              },
              `Filesystem tool ${configData.tools.filesystem.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Shell tool",
        checked: configData.tools.shell.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  shell: {
                    enabled: !configData.tools.shell.enabled,
                  },
                },
              },
              `Shell tool ${configData.tools.shell.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Sleep tool",
        checked: configData.tools.sleep.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  sleep: {
                    enabled: !configData.tools.sleep.enabled,
                  },
                },
              },
              `Sleep tool ${configData.tools.sleep.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Subagents",
        checked: configData.tools.subagents.enabled,
        value: () => {
          if (
            updateConfig(
              {
                tools: {
                  ...config.tools,
                  subagents: {
                    ...config.tools.subagents,
                    enabled: !configData.tools.subagents.enabled,
                  },
                },
              },
              `Subagents ${configData.tools.subagents.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-tools" });
          }
        },
      },
      {
        label: "Back",
        value: () => setScreen({ kind: "config-general" }),
      },
    ];

    return (
      <MenuScreen
        title="Tools"
        description="Enable, disable, and configure built-in tools."
        items={items}
      />
    );
  };

  const renderProvidersMenu = () => {
    const providerItems: MenuItem[] = config.providers.map((provider) => ({
      key: `provider:${provider.name}`,
      label: `${provider.name} • ${providerLabel(provider.provider)} • ${providerUsage(provider.name).join(" · ") || "Unused"}`,
      boldSubstring: provider.name,
      value: () =>
        setScreen({ kind: "config-provider-edit", name: provider.name }),
    }));

    const items: MenuItem[] = [
      {
        label: "Add provider",
        value: () => {
          setReplaceProvider(undefined);
          setProviderDraft({ name: "" });
          setProviderDraftType(SUPPORTED_PROVIDER_TYPES[0]);
          setScreen({ kind: "config-provider-create" });
        },
      },
      ...providerItems,
      {
        label: "Back",
        value: () => setScreen({ kind: "config" }),
      },
    ];

    return (
      <MenuScreen
        title="Providers"
        description="Configure reusable provider credentials and shared params."
        items={items}
      />
    );
  };

  const renderProviderCreateMenu = () => {
    if (screen.kind !== "config-provider-create" || !providerDraft) {
      return null;
    }
    const providerType = providerDraftType ?? SUPPORTED_PROVIDER_TYPES[0];
    const providerFields = PROVIDER_FIELD_DEFINITIONS[providerType];
    const items: MenuItem[] = [
      {
        label: `Name • ${providerDraft.name?.trim() ? providerDraft.name : "not set"}`,
        value: () =>
          editProviderDraftField(
            {
              key: "name",
              label: "Name",
              kind: "string",
              placeholder: "openai-prod",
            },
            providerDraft.name ?? "",
          ),
      },
      {
        label: `Type • ${providerLabel(providerType)}`,
        value: () => setScreen({ kind: "config-provider-create-type" }),
      },
      ...providerFields
        .flatMap((field): TypedFieldDefinition[] =>
          field.kind === "bedrockCredentials"
            ? [
                {
                  key: "accessKeyId",
                  label: "Access key ID",
                  kind: "string",
                  sensitive: true,
                  note: field.note,
                },
                {
                  key: "secretAccessKey",
                  label: "Secret access key",
                  kind: "string",
                  sensitive: true,
                  note: field.note,
                },
              ]
            : [field],
        )
        .map((definition) => ({
          key: `provider-create-field:${definition.key}`,
          label: `${definition.label} • ${
            definition.sensitive && providerDraft[definition.key]
              ? "[REDACTED]"
              : formatDraftFieldValue(
                  {
                    key: definition.key,
                    label: definition.label,
                    placeholder: definition.placeholder,
                    note: definition.note,
                  },
                  providerDraft[definition.key],
                )
          }`,
          value: () => {
            if (definition.kind === "optionalBoolean") {
              updateProviderDraftField(
                definition.key,
                isTruthyToggle(providerDraft[definition.key]) ? "no" : "yes",
              );
              return;
            }
            editProviderDraftField(
              definition,
              providerDraft[definition.key] ?? "",
            );
          },
        })),
      {
        label: "Save",
        value: () => {
          const name = (providerDraft.name ?? "").trim();
          if (!name) {
            throw new Error("Name is required.");
          }
          if (
            name !== replaceProvider &&
            config.providers.some((provider) => provider.name === name)
          ) {
            throw new Error(`A provider named "${name}" already exists.`);
          }
          const options = providerOptionsTemplate(providerType) as Record<
            string,
            unknown
          >;
          for (const definition of providerFields) {
            if (definition.kind === "openaiApi") {
              const nextValue = parseTypedFieldValue(
                providerDraft[definition.key] ?? "",
                definition,
              );
              options.api = nextValue;
              continue;
            }
            if (definition.kind === "bedrockCredentials") {
              const accessKeyId = normalizeOptional(
                providerDraft.accessKeyId ?? "",
              );
              const secretAccessKey = normalizeOptional(
                providerDraft.secretAccessKey ?? "",
              );
              if (
                (accessKeyId === undefined) !==
                (secretAccessKey === undefined)
              ) {
                throw new Error(
                  "Access key ID and secret access key must be provided together.",
                );
              }
              options.accessKeyId = accessKeyId;
              options.secretAccessKey = secretAccessKey;
              continue;
            }
            if (definition.kind === "promptCache") {
              continue;
            }
            options[definition.key] = parseTypedFieldValue(
              providerDraft[definition.key] ?? "",
              definition,
            );
          }
          const next = {
            name,
            provider: providerType,
            options,
          } as ProviderEntry;
          const changes = replaceProvider
            ? renameProvider(replaceProvider, name)
            : undefined;
          if (
            updateConfig(
              changes
                ? {
                    ...changes,
                    providers: changes.providers.map((p) =>
                      p.name === name ? next : p,
                    ),
                  }
                : { providers: addProviderEntry(next) },
              "Saved provider " + name + ".",
            )
          ) {
            setProviderDraft(null);
            setProviderDraftType(null);
            setScreen({ kind: "config-provider-edit", name });
          }
        },
      },
      {
        label: "Back",
        value: () => {
          setProviderDraft(null);
          setProviderDraftType(null);
          setScreen({ kind: "config-providers" });
        },
      },
    ];

    return (
      <MenuScreen
        title={
          replaceProvider ? "Replace provider settings" : "Add a new provider"
        }
        description={
          replaceProvider
            ? "Saving replaces all connection settings. Cancel to keep the current provider."
            : "Select a field to edit, then save when you’re done."
        }
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderProviderEditMenu = () => {
    if (screen.kind !== "config-provider-edit") {
      return null;
    }
    const { name } = screen;
    const entry = config.providers.find((provider) => provider.name === name);
    if (!entry) {
      return null;
    }
    const uses = providerUsage(entry.name);
    const providerFields = PROVIDER_FIELD_DEFINITIONS[entry.provider];
    const providerOptions = entry.options as Record<string, unknown>;

    const items: MenuItem[] = [
      {
        label: `Name • ${entry.name}`,
        value: () =>
          promptValue({
            title: "Rename provider",
            label: "Name",
            initialValue: entry.name,
            onSubmit: async (value) => {
              const next = value.trim();
              if (!next) {
                throw new Error("Name is required.");
              }
              if (next === entry.name) {
                setPrompt(null);
                return;
              }
              if (config.providers.some((provider) => provider.name === next)) {
                throw new Error(`A provider named "${next}" already exists.`);
              }
              if (
                updateConfig(
                  renameProvider(entry.name, next),
                  `Renamed provider "${entry.name}" to "${next}".`,
                )
              ) {
                setPrompt(null);
                setScreen({ kind: "config-provider-edit", name: next });
              }
            },
          }),
      },
      {
        label: `Type • ${providerLabel(entry.provider)}`,
        value: () =>
          setScreen({ kind: "config-provider-type", name: entry.name }),
      },
      ...providerFields.map(
        (definition) =>
          ({
            key: `provider-field:${entry.name}:${definition.key}`,
            label: `${definition.label} • ${formatTypedFieldValue(
              definition,
              definition.kind === "bedrockCredentials"
                ? providerOptions.accessKeyId && providerOptions.secretAccessKey
                : definition.kind === "promptCache"
                  ? formatPromptCacheSummary(providerOptions.promptCache)
                  : providerOptions[definition.key],
            )}`,
            value: () => {
              if (definition.kind === "openaiApi") {
                setScreen({
                  kind: "config-provider-openai-api",
                  name: entry.name,
                });
                return;
              }
              if (definition.kind === "promptCache") {
                setScreen({
                  kind: "config-provider-prompt-cache",
                  name: entry.name,
                });
                return;
              }
              if (definition.kind === "optionalBoolean") {
                const currentValue = providerOptions[definition.key];
                const nextValue = currentValue === true ? false : true;
                updateConfig(
                  {
                    providers: patchProvider(entry.name, {
                      [definition.key]: nextValue,
                    }),
                  },
                  `Updated ${definition.label.toLowerCase()} for "${entry.name}" to ${nextValue ? "yes" : "no"}.`,
                );
                return;
              }
              if (definition.kind === "bedrockCredentials") {
                promptValue({
                  title: "Update static credentials",
                  label: "Access key ID",
                  credential: true,
                  initialValue:
                    typeof providerOptions.accessKeyId === "string"
                      ? providerOptions.accessKeyId
                      : "",
                  placeholder: "AKIA...",
                  note: definition.note,
                  onSubmit: async (accessKeyIdValue) => {
                    promptValue({
                      title: "Update static credentials",
                      label: "Secret access key",
                      credential: true,
                      initialValue:
                        typeof providerOptions.secretAccessKey === "string"
                          ? providerOptions.secretAccessKey
                          : "",
                      placeholder: "...",
                      onSubmit: async (secretAccessKeyValue) => {
                        const accessKeyId = normalizeOptional(accessKeyIdValue);
                        const secretAccessKey =
                          normalizeOptional(secretAccessKeyValue);
                        if (
                          (accessKeyId === undefined) !==
                          (secretAccessKey === undefined)
                        ) {
                          throw new Error(
                            "Access key ID and secret access key must be provided together.",
                          );
                        }
                        if (
                          updateConfig(
                            {
                              providers: patchProvider(entry.name, {
                                accessKeyId,
                                secretAccessKey,
                              }),
                            },
                            `Updated static credentials for "${entry.name}".`,
                          )
                        ) {
                          setPrompt(null);
                        }
                      },
                    });
                  },
                });
                return;
              }
              promptValue({
                title: `Update ${definition.label}`,
                label: definition.label,
                credential:
                  definition.sensitive || definition.kind === "stringRecord",
                initialValue:
                  definition.kind === "stringRecord"
                    ? providerOptions[definition.key]
                      ? compactJson(providerOptions[definition.key])
                      : ""
                    : providerOptions[definition.key] !== undefined
                      ? String(providerOptions[definition.key])
                      : "",
                placeholder: definition.placeholder,
                note: definition.note,
                onSubmit: async (value) => {
                  const nextValue = parseTypedFieldValue(value, definition);
                  if (
                    updateConfig(
                      {
                        providers: patchProvider(entry.name, {
                          [definition.key]: nextValue,
                        }),
                      },
                      `Updated ${definition.label.toLowerCase()} for "${entry.name}".`,
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              });
            },
          }) satisfies MenuItem,
      ),
      ...(uses.length > 0
        ? []
        : [
            {
              label: `Delete "${entry.name}"`,
              boldSubstring: entry.name,
              value: () =>
                setScreen({
                  kind: "config-provider-delete-confirm",
                  name: entry.name,
                }),
            } satisfies MenuItem,
          ]),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-providers" }),
      },
    ];

    return (
      <MenuScreen
        title={`Edit provider • ${entry.name}`}
        description={
          uses.length > 0
            ? `Used by ${uses.join(", ")}. Renaming updates references. Remove these references before deleting.`
            : "Edit shared provider settings or delete this provider."
        }
        items={items}
      />
    );
  };

  const renderOpenAIApiMenu = () => {
    if (screen.kind !== "config-provider-openai-api") {
      return null;
    }
    const entry = config.providers.find(
      (provider) => provider.name === screen.name,
    );
    if (!entry) {
      return null;
    }
    const current = "api" in entry.options ? entry.options.api : undefined;
    const items: MenuItem[] = [
      {
        label:
          current === undefined
            ? "Not set (responses) • current"
            : "Not set (clear value)",
        value: () => {
          if (
            updateConfig(
              { providers: patchProvider(entry.name, { api: undefined }) },
              `Cleared API for "${entry.name}".`,
            )
          ) {
            setScreen({ kind: "config-provider-edit", name: entry.name });
          }
        },
      },
      ...(["responses", "chat"] as const).map((value) => ({
        label: current === value ? `${value} • current` : value,
        value: () => {
          if (
            updateConfig(
              { providers: patchProvider(entry.name, { api: value }) },
              `Updated API for "${entry.name}" to "${value}".`,
            )
          ) {
            setScreen({ kind: "config-provider-edit", name: entry.name });
          }
        },
      })),
      {
        label: "Back",
        value: () =>
          setScreen({ kind: "config-provider-edit", name: entry.name }),
      },
    ];

    return (
      <MenuScreen
        title={`Choose API • ${entry.name}`}
        description='Pick one: "responses" (default, supports thought summaries) or "chat" (compatibility mode).'
        items={items}
      />
    );
  };

  /** An object enables in-memory caching. Disk snapshots require explicit opt-in. */
  const renderPromptCacheMenu = () => {
    if (screen.kind !== "config-provider-prompt-cache") {
      return null;
    }
    const entry = config.providers.find(
      (provider) => provider.name === screen.name,
    );
    if (!entry) {
      return null;
    }
    const current =
      "promptCache" in entry.options
        ? ((entry.options as Record<string, unknown>).promptCache as
            MlxPromptCacheConfig | false | null | undefined)
        : undefined;
    const enabled =
      current !== undefined && current !== null && current !== false;
    const poolConfig = enabled ? current : undefined;

    const patchField = (
      key: "minTokens" | "maxEntries" | "ttl" | "maxBytes",
      next: number | undefined,
    ) => {
      const merged = { ...(poolConfig ?? {}), [key]: next };
      return patchProvider(entry.name, { promptCache: merged });
    };

    const numberField = (
      key: "minTokens" | "maxEntries" | "ttl" | "maxBytes",
      label: string,
      placeholder: string,
      note: string,
    ): MenuItem => ({
      label: `${label} • ${poolConfig?.[key] !== undefined ? poolConfig[key] : "default"}`,
      value: () =>
        promptValue({
          title: `Update ${label}`,
          label,
          initialValue:
            poolConfig?.[key] !== undefined ? String(poolConfig[key]) : "",
          placeholder,
          note,
          onSubmit: async (value) => {
            const trimmed = normalizeOptional(value);
            const next =
              trimmed === undefined
                ? undefined
                : parseNumber(trimmed, label, {
                    integer: true,
                    min: key === "minTokens" || key === "maxBytes" ? 0 : 1,
                  });
            if (
              updateConfig(
                { providers: patchField(key, next) },
                `Updated prompt-cache ${key} for "${entry.name}".`,
              )
            ) {
              setPrompt(null);
            }
          },
        }),
    });

    const items: MenuItem[] = [
      {
        label: `Enabled • ${enabled ? "Yes" : "No"}`,
        value: () => {
          const next = enabled ? undefined : (poolConfig ?? {});
          if (
            updateConfig(
              { providers: patchProvider(entry.name, { promptCache: next }) },
              `${enabled ? "Disabled" : "Enabled"} prompt cache for "${entry.name}".`,
            )
          ) {
            setScreen({
              kind: "config-provider-prompt-cache",
              name: entry.name,
            });
          }
        },
      },
      {
        label: `Save text snapshots on disk (unencrypted) • ${poolConfig?.persist ? "Yes" : "No"}`,
        value: () => {
          const persist = !poolConfig?.persist;
          if (
            updateConfig(
              {
                providers: patchProvider(entry.name, {
                  promptCache: { ...poolConfig, persist },
                }),
              },
              `${persist ? "Enabled" : "Disabled"} MLX disk snapshots for "${entry.name}".`,
            )
          )
            setScreen({
              kind: "config-provider-prompt-cache",
              name: entry.name,
            });
        },
      },
      numberField(
        "maxBytes",
        "Memory budget (bytes)",
        "536870912",
        "Limits retained KV state and token IDs. Zero disables memory retention. Leave blank for automatic eviction.",
      ),
      numberField(
        "maxEntries",
        "Max entries",
        "16",
        "Maximum cached prefixes kept at once (LRU-evicted beyond this). Leave blank for mlex's default (16).",
      ),
      numberField(
        "ttl",
        "TTL (seconds)",
        "300",
        "How long an unused cache entry is kept before eviction. Leave blank for mlex's default (300, i.e. 5 minutes).",
      ),
      numberField(
        "minTokens",
        "Min cacheable tokens",
        "8",
        "Prompts shorter than this many tokens are never cached. Leave blank for mlex's default (8).",
      ),
      {
        label: "Back",
        value: () =>
          setScreen({ kind: "config-provider-edit", name: entry.name }),
      },
    ];

    return (
      <MenuScreen
        title={`Prompt cache • ${entry.name}`}
        description="Setting a limit or enabling disk snapshots also enables the cache. Disk snapshots can contain sensitive chat data."
        items={items}
      />
    );
  };

  const renderProviderTypeMenu = () => {
    if (screen.kind !== "config-provider-type") {
      return null;
    }
    const { name } = screen;
    const entry = config.providers.find((provider) => provider.name === name);
    if (!entry) {
      return null;
    }
    const items: MenuItem[] = [
      ...SUPPORTED_PROVIDER_TYPES.map((provider) => ({
        label:
          providerLabel(provider) +
          (provider === entry.provider ? " • current" : ""),
        value: () => {
          if (provider === entry.provider)
            return setScreen({ kind: "config-provider-edit", name });
          setReplaceProvider(name);
          setProviderDraft({ name });
          setProviderDraftType(provider);
          setScreen({ kind: "config-provider-create" });
        },
      })),
      {
        label: "Back",
        value: () =>
          setScreen({ kind: "config-provider-edit", name: entry.name }),
      },
    ];

    return (
      <MenuScreen
        title={`Choose provider type • ${entry.name}`}
        description="Pick which runtime provider this shared config targets."
        items={items}
      />
    );
  };

  const renderProviderAddTypeMenu = () => (
    <MenuScreen
      filterable
      title="Choose provider type"
      description="Save credentials and connection settings once for compatible models."
      items={[
        ...SUPPORTED_PROVIDER_TYPES.map((p) => ({
          label: providerLabel(p),
          value: () => {
            if (p !== providerDraftType) {
              setProviderDraft({ name: providerDraft?.name ?? "" });
              setProviderDraftType(p);
            }
            setScreen({ kind: "config-provider-create" });
          },
        })),
        {
          label: "Back",
          value: () => setScreen({ kind: "config-provider-create" }),
        },
      ]}
    />
  );

  const renderProviderDeleteConfirm = () => {
    if (screen.kind !== "config-provider-delete-confirm") {
      return null;
    }
    const { name } = screen;
    return (
      <Confirmation
        title="Delete provider?"
        description={`Remove "${name}" from the configured providers?`}
        cancelLabel="Keep provider"
        onCancel={() => setScreen({ kind: "config-provider-edit", name })}
        confirmLabel={"Remove provider"}
        onConfirm={() => {
          if (
            updateConfig(
              { providers: removeProvider(name) },
              `Deleted provider "${name}".`,
            )
          ) {
            setScreen({ kind: "config-providers" });
          }
        }}
      />
    );
  };

  const llmProviders = config.providers.filter(supportsLlm);
  const renderLlmsMenu = () => {
    const llmItems: MenuItem[] = config.llms.map((m) => ({
      key: `llm:${m.name}`,
      label: m.name,
      isDefault: m.name === defaultLlm.name,
      summary: (m.goal ? "Goal judge · " : "") + llmSummary(m),
      boldSubstring: m.name,
      value: () => setScreen({ kind: "config-llm-edit", name: m.name }),
    }));

    const items: MenuItem[] = [
      {
        label: "Add LLM",
        value: () => {
          if (llmProviders.length === 0) {
            throw new Error(
              "Add at least one provider first so the model can reference it.",
            );
          }
          const providerName = llmProviders[0]!.name;
          const providerType = llmProviders[0]!.provider;
          setLlmDraft({
            name: "",
            provider: providerName,
            model: defaultModelForProviderType(providerType),
            temperature: "",
            topP: "",
            maxTokens: "",
            context: "",
            metadataName: "",
            metadataContext: "",
            metadataCostInput: "",
            metadataCostCache: "",
            metadataCostOutput: "",
            metadataModalityText: "",
            metadataModalityImage: "",
            metadataModalityPdf: "",
            metadataModalityAudio: "",
            metadataModalityVideo: "",
          });
          setScreen({ kind: "config-llm-create" });
        },
      },
      ...llmItems,
      {
        label: "Back",
        value: () => setScreen({ kind: "config" }),
      },
    ];

    return (
      <MenuScreen
        title={modelTabs.llm}
        filterable
        description="Add, edit, or remove named LLM configurations. The default is used for new sessions."
        items={items}
      />
    );
  };

  const renderLlmCreateMenu = () => {
    if (screen.kind !== "config-llm-create" || !llmDraft) {
      return null;
    }
    const provider = llmProviders.find(
      (candidate) => candidate.name === llmDraft.provider,
    );
    const providerType = provider?.provider;
    const items: MenuItem[] = [
      {
        label: `Name • ${llmDraft.name?.trim() ? llmDraft.name : "not set"}`,
        value: () => editLlmDraftField("Name", "name", llmDraft.name ?? ""),
      },
      {
        label: `Provider • ${llmDraft.provider ?? "not set"}`,
        value: () => setScreen({ kind: "config-llm-create-provider" }),
      },
      {
        label: `Model • ${llmDraft.model?.trim() ? llmDraft.model : "not set"}`,
        value: () =>
          editLlmDraftField(
            "Model",
            "model",
            llmDraft.model ?? "",
            providerType
              ? `Suggested default for ${providerType}: ${defaultModelForProviderType(providerType)}`
              : undefined,
          ),
      },
      ...LLM_FIELD_DEFINITIONS.map((definition) => ({
        key: `llm-create-field:${definition.key}`,
        advanced: true,
        label: `${definition.label} • ${formatDraftFieldValue(
          {
            key: definition.key,
            label: definition.label,
            placeholder: definition.placeholder,
            note: definition.note,
          },
          llmDraft[definition.key],
        )}`,
        value: () =>
          editLlmDraftField(
            definition.label,
            definition.key,
            llmDraft[definition.key] ?? "",
            definition.note,
          ),
      })),
      ...LLM_METADATA_FIELD_DEFINITIONS.map((definition) => ({
        key: `llm-create-metadata:${definition.key}`,
        advanced: true,
        label: `${definition.label} • ${formatDraftFieldValue(
          {
            key: definition.key,
            label: definition.label,
            placeholder: definition.placeholder,
            note: definition.note,
          },
          llmDraft[definition.key],
        )}`,
        value: () =>
          editLlmDraftField(
            definition.label,
            definition.key,
            llmDraft[definition.key] ?? "",
            definition.note,
          ),
      })),
      {
        label: "Save",
        value: () => {
          const name = (llmDraft.name ?? "").trim();
          if (!name) {
            throw new Error("Name is required.");
          }
          if (config.llms.some((llm) => llm.name === name)) {
            throw new Error(`An LLM named "${name}" already exists.`);
          }
          const providerName = (llmDraft.provider ?? "").trim();
          if (!providerName) {
            throw new Error("Provider is required.");
          }
          const selectedProvider = llmProviders.find(
            (candidate) => candidate.name === providerName,
          );
          if (!selectedProvider) {
            throw new Error(`Provider "${providerName}" does not exist.`);
          }
          const model = (llmDraft.model ?? "").trim();
          if (!model) {
            throw new Error("Model is required.");
          }
          const options: Record<string, unknown> = { model };
          for (const definition of LLM_FIELD_DEFINITIONS) {
            options[definition.key] = parseTypedFieldValue(
              llmDraft[definition.key] ?? "",
              definition,
            );
          }
          const metadata = buildLlmMetadataFromFields(llmDraft);
          if (
            updateConfig(
              {
                llms: addLlmEntry({
                  name,
                  provider: providerName,
                  options: options as LlmEntry["options"],
                  ...(metadata ? { metadata } : {}),
                  default: false,
                }),
              },
              `Added LLM "${name}".`,
            )
          ) {
            setLlmDraft(null);
            setScreen({ kind: "config-llm-edit", name });
          }
        },
      },
      {
        label: "Back",
        value: () => {
          setLlmDraft(null);
          setScreen({ kind: "config-llms" });
        },
      },
    ];

    return (
      <MenuScreen
        expansion={expansion}
        title="Add a new LLM"
        description="Select a field to edit, then save when you're done."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderLlmEditMenu = () => {
    if (screen.kind !== "config-llm-edit") {
      return null;
    }
    const { name } = screen;
    const entry = config.llms.find((m) => m.name === name);
    if (!entry) {
      return null;
    }
    const isOnly = config.llms.length === 1;
    const isDefault = entry.name === defaultLlm.name;
    const llmOptions = entry.options as Record<string, unknown>;
    const llmMetadata = (entry.metadata ?? {}) as Record<string, unknown>;
    const llmMetadataCosts = (llmMetadata.costs ?? {}) as Record<
      string,
      unknown
    >;
    const llmMetadataModality = (llmMetadata.modality ?? {}) as Record<
      string,
      unknown
    >;

    const items: MenuItem[] = [
      {
        label: `Name • ${entry.name}`,
        value: () =>
          promptValue({
            title: "Rename LLM",
            label: "Name",
            initialValue: entry.name,
            onSubmit: async (value) => {
              const next = value.trim();
              if (!next) {
                throw new Error("Name is required.");
              }
              if (next === entry.name) {
                setPrompt(null);
                return;
              }
              if (config.llms.some((m) => m.name === next)) {
                throw new Error(`An LLM named "${next}" already exists.`);
              }
              if (
                updateConfig(
                  { llms: renameLlm(entry.name, next) },
                  `Renamed "${entry.name}" to "${next}".`,
                )
              ) {
                setPrompt(null);
                setScreen({ kind: "config-llm-edit", name: next });
              }
            },
          }),
      },
      {
        label: `Provider • ${entry.provider}`,
        value: () =>
          setScreen({ kind: "config-llm-provider", name: entry.name }),
      },
      {
        label: `Model • ${entry.options.model}`,
        value: () =>
          promptValue({
            title: "Update model id",
            label: "Model",
            initialValue: entry.options.model,
            note: (() => {
              const providerType = llmProviders.find(
                (provider) => provider.name === entry.provider,
              )?.provider;
              return providerType
                ? `Suggested default for ${providerType}: ${defaultModelForProviderType(providerType)}`
                : undefined;
            })(),
            onSubmit: async (value) => {
              const model = value.trim();
              if (!model) {
                throw new Error("Model is required.");
              }
              if (
                updateConfig(
                  { llms: patchLlm(entry.name, { model }) },
                  "Updated model id.",
                )
              ) {
                setPrompt(null);
              }
            },
          }),
      },
      ...LLM_FIELD_DEFINITIONS.map(
        (definition) =>
          ({
            key: `llm-field:${entry.name}:${definition.key}`,
            advanced: true,
            label: `${definition.label} • ${formatTypedFieldValue(
              definition,
              llmOptions[definition.key],
            )}`,
            value: () =>
              promptValue({
                title: `Update ${definition.label}`,
                label: definition.label,
                credential:
                  definition.sensitive || definition.kind === "stringRecord",
                initialValue:
                  llmOptions[definition.key] !== undefined
                    ? String(llmOptions[definition.key])
                    : "",
                placeholder: definition.placeholder,
                note: definition.note,
                onSubmit: async (value) => {
                  const nextValue = parseTypedFieldValue(value, definition);
                  if (
                    updateConfig(
                      {
                        llms: patchLlm(entry.name, {
                          [definition.key]: nextValue,
                        }),
                      },
                      `Updated ${definition.label.toLowerCase()} for "${entry.name}".`,
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              }),
          }) satisfies MenuItem,
      ),
      ...LLM_METADATA_FIELD_DEFINITIONS.map(
        (definition) =>
          ({
            key: `llm-metadata-field:${entry.name}:${definition.key}`,
            advanced: true,
            label: `${definition.label} • ${formatDraftFieldValue(
              definition,
              (() => {
                switch (definition.key) {
                  case "metadataName":
                    return typeof llmMetadata.name === "string"
                      ? llmMetadata.name
                      : undefined;
                  case "metadataContext":
                    return llmMetadata.context !== undefined
                      ? String(llmMetadata.context)
                      : undefined;
                  case "metadataCostInput":
                    return llmMetadataCosts["input/m"] !== undefined
                      ? String(llmMetadataCosts["input/m"])
                      : undefined;
                  case "metadataCostCache":
                    return llmMetadataCosts["cache/m"] !== undefined
                      ? String(llmMetadataCosts["cache/m"])
                      : undefined;
                  case "metadataCostOutput":
                    return llmMetadataCosts["output/m"] !== undefined
                      ? String(llmMetadataCosts["output/m"])
                      : undefined;
                  case "metadataModalityText":
                    return llmMetadataModality.text !== undefined
                      ? String(llmMetadataModality.text)
                      : undefined;
                  case "metadataModalityImage":
                    return llmMetadataModality.image !== undefined
                      ? String(llmMetadataModality.image)
                      : undefined;
                  case "metadataModalityPdf":
                    return llmMetadataModality.pdf !== undefined
                      ? String(llmMetadataModality.pdf)
                      : undefined;
                  case "metadataModalityAudio":
                    return llmMetadataModality.audio !== undefined
                      ? String(llmMetadataModality.audio)
                      : undefined;
                  case "metadataModalityVideo":
                    return llmMetadataModality.video !== undefined
                      ? String(llmMetadataModality.video)
                      : undefined;
                  default:
                    return undefined;
                }
              })(),
            )}`,
            value: () =>
              promptValue({
                title: `Update ${definition.label}`,
                label: definition.label,
                credential:
                  definition.sensitive || definition.kind === "stringRecord",
                initialValue:
                  definition.key === "metadataName"
                    ? typeof llmMetadata.name === "string"
                      ? llmMetadata.name
                      : ""
                    : definition.key === "metadataContext"
                      ? llmMetadata.context !== undefined
                        ? String(llmMetadata.context)
                        : ""
                      : definition.key === "metadataCostInput"
                        ? llmMetadataCosts["input/m"] !== undefined
                          ? String(llmMetadataCosts["input/m"])
                          : ""
                        : definition.key === "metadataCostCache"
                          ? llmMetadataCosts["cache/m"] !== undefined
                            ? String(llmMetadataCosts["cache/m"])
                            : ""
                          : definition.key === "metadataCostOutput"
                            ? llmMetadataCosts["output/m"] !== undefined
                              ? String(llmMetadataCosts["output/m"])
                              : ""
                            : definition.key === "metadataModalityText"
                              ? llmMetadataModality.text !== undefined
                                ? String(llmMetadataModality.text)
                                : ""
                              : definition.key === "metadataModalityImage"
                                ? llmMetadataModality.image !== undefined
                                  ? String(llmMetadataModality.image)
                                  : ""
                                : definition.key === "metadataModalityPdf"
                                  ? llmMetadataModality.pdf !== undefined
                                    ? String(llmMetadataModality.pdf)
                                    : ""
                                  : definition.key === "metadataModalityAudio"
                                    ? llmMetadataModality.audio !== undefined
                                      ? String(llmMetadataModality.audio)
                                      : ""
                                    : llmMetadataModality.video !== undefined
                                      ? String(llmMetadataModality.video)
                                      : "",
                placeholder: definition.placeholder,
                note: definition.note,
                onSubmit: async (value) => {
                  const draftFields = {
                    metadataName:
                      typeof llmMetadata.name === "string"
                        ? llmMetadata.name
                        : "",
                    metadataContext:
                      llmMetadata.context !== undefined
                        ? String(llmMetadata.context)
                        : "",
                    metadataCostInput:
                      llmMetadataCosts["input/m"] !== undefined
                        ? String(llmMetadataCosts["input/m"])
                        : "",
                    metadataCostCache:
                      llmMetadataCosts["cache/m"] !== undefined
                        ? String(llmMetadataCosts["cache/m"])
                        : "",
                    metadataCostOutput:
                      llmMetadataCosts["output/m"] !== undefined
                        ? String(llmMetadataCosts["output/m"])
                        : "",
                    metadataModalityText:
                      llmMetadataModality.text !== undefined
                        ? String(llmMetadataModality.text)
                        : "",
                    metadataModalityImage:
                      llmMetadataModality.image !== undefined
                        ? String(llmMetadataModality.image)
                        : "",
                    metadataModalityPdf:
                      llmMetadataModality.pdf !== undefined
                        ? String(llmMetadataModality.pdf)
                        : "",
                    metadataModalityAudio:
                      llmMetadataModality.audio !== undefined
                        ? String(llmMetadataModality.audio)
                        : "",
                    metadataModalityVideo:
                      llmMetadataModality.video !== undefined
                        ? String(llmMetadataModality.video)
                        : "",
                    [definition.key]: value,
                  };
                  const metadata = buildLlmMetadataFromFields(draftFields);
                  if (
                    updateConfig(
                      {
                        llms: config.llms.map((llm) =>
                          llm.name === entry.name ? { ...llm, metadata } : llm,
                        ),
                      },
                      `Updated ${definition.label.toLowerCase()} for "${entry.name}".`,
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              }),
          }) satisfies MenuItem,
      ),
      {
        label: isDefault ? "Default • yes" : "Set as default",
        value: () => {
          if (isDefault) {
            return;
          }
          updateConfig(
            { llms: setDefaultLlm(entry.name) },
            `Set "${entry.name}" as default LLM.`,
          );
        },
      },
      {
        label: "Use as goal judge",
        checked: !!entry.goal,
        detail: entry.goal
          ? "Turn off to use the default model for /goal reviews."
          : "Review conversations for /goal requests. Replaces the current judge.",
        value: () => {
          updateConfig(
            {
              llms: config.llms.map((llm) => ({
                ...llm,
                goal: (!entry.goal && llm.name === entry.name) || undefined,
              })),
            },
            entry.goal
              ? "Goals will use the default model."
              : `Set "${entry.name}" as goal judge.`,
          );
        },
      },
      ...(isOnly || isDefault
        ? []
        : [
            {
              label: `Delete "${entry.name}"`,
              boldSubstring: entry.name,
              value: () =>
                setScreen({
                  kind: "config-llm-delete-confirm",
                  name: entry.name,
                }),
            } satisfies MenuItem,
          ]),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-llms" }),
      },
    ];

    return (
      <MenuScreen
        expansion={expansion}
        title={`Edit LLM • ${entry.name}`}
        description={
          isOnly
            ? "This is the only LLM and cannot be deleted."
            : isDefault
              ? "This is the default LLM. Set another as default to enable deletion."
              : "Edit fields, set as default, or delete this LLM."
        }
        items={items}
      />
    );
  };

  const renderLlmCreateProviderMenu = () => {
    if (screen.kind !== "config-llm-create-provider" || !llmDraft) {
      return null;
    }
    const items: MenuItem[] = [
      ...llmProviders.map((provider) => ({
        label:
          provider.name === llmDraft.provider
            ? `${provider.name} • current`
            : `${provider.name} • ${provider.provider}`,
        value: () => {
          setLlmDraft((current) =>
            current
              ? {
                  ...current,
                  provider: provider.name,
                  model: defaultModelForProviderType(provider.provider),
                }
              : current,
          );
          setScreen({ kind: "config-llm-create" });
        },
      })),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-llm-create" }),
      },
    ];

    return (
      <MenuScreen
        title="Choose provider"
        description="Pick which shared provider config this LLM should use."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderLlmProviderMenu = () => {
    if (screen.kind !== "config-llm-provider") {
      return null;
    }
    const { name } = screen;
    const entry = config.llms.find((m) => m.name === name);
    if (!entry) {
      return null;
    }
    const items: MenuItem[] = [
      ...llmProviders.map((provider) => ({
        label:
          provider.name === entry.provider
            ? `${provider.name} • current`
            : `${provider.name} • ${provider.provider}`,
        value: () => {
          if (
            updateConfig(
              {
                llms: config.llms.map((llm) =>
                  llm.name === entry.name
                    ? {
                        ...llm,
                        provider: provider.name,
                        options: {
                          ...llm.options,
                          model: defaultModelForProviderType(provider.provider),
                        },
                      }
                    : llm,
                ),
              },
              `Updated provider for "${entry.name}" to "${provider.name}" and scaffolded its default model.`,
            )
          ) {
            setScreen({ kind: "config-llm-edit", name: entry.name });
          }
        },
      })),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-llm-edit", name: entry.name }),
      },
    ];

    return (
      <MenuScreen
        title={`Choose provider • ${entry.name}`}
        description="Pick which shared provider config this LLM should use."
        items={items}
      />
    );
  };

  const renderLlmDeleteConfirm = () => {
    if (screen.kind !== "config-llm-delete-confirm") {
      return null;
    }
    const { name } = screen;
    return (
      <Confirmation
        title="Delete LLM?"
        description={`Remove "${name}" from the configured LLMs?`}
        cancelLabel="Keep LLM"
        onCancel={() => setScreen({ kind: "config-llm-edit", name })}
        confirmLabel={"Remove LLM"}
        onConfirm={() => {
          if (
            updateConfig({ llms: removeLlm(name) }, `Deleted LLM "${name}".`)
          ) {
            setScreen({ kind: "config-llms" });
          }
        }}
      />
    );
  };

  const renderPromptsConfigMenu = () => {
    const promptKeys = Object.keys(
      PROMPT_LABELS,
    ) as (keyof ConfigData["prompts"])[];
    const items: MenuItem[] = [
      ...promptKeys.map((key) => {
        const enabled = configData.prompts[key];
        const label = PROMPT_LABELS[key];
        return {
          label,
          checked: enabled,
          value: () => {
            if (
              updateConfig(
                {
                  prompts: {
                    ...config.prompts,
                    [key]: !enabled,
                  },
                },
                `${label} prompt ${enabled ? "disabled" : "enabled"}.`,
              )
            ) {
              setScreen({ kind: "config-prompts" });
            }
          },
        };
      }),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-general" }),
      },
    ];

    return (
      <MenuScreen
        title="Prompts"
        description="Choose which bundled harness prompt sections are included in future sessions."
        items={items}
      />
    );
  };

  const renderSearchProviderMenu = () => {
    const items: MenuItem[] = [
      ...(
        [
          "brave",
          "duckduckgo",
          "exa",
          "firecrawl",
          "litellm",
          "serper",
          "tavily",
        ] as const
      ).map((provider) => ({
        label:
          provider === configData.search.provider
            ? `${SEARCH_PROVIDER_LABELS[provider]} • current`
            : SEARCH_PROVIDER_LABELS[provider],
        value: () => {
          if (
            updateConfig(
              {
                search: {
                  ...config.search,
                  provider,
                },
              },
              `Updated search provider to "${SEARCH_PROVIDER_LABELS[provider]}".`,
            )
          ) {
            setScreen({ kind: "config-search" });
          }
        },
      })),
      {
        label: "Back",
        value: () => setScreen({ kind: "config-search" }),
      },
    ];

    return (
      <MenuScreen
        title="Search provider"
        description="Pick which web search provider to use."
        items={items}
      />
    );
  };

  const renderSearchConfigMenu = () => {
    const activeProvider = configData.search.provider;
    const activeProviderLabel = SEARCH_PROVIDER_LABELS[activeProvider];
    const isDuckDuckGo = activeProvider === "duckduckgo";
    const isLiteLLM = activeProvider === "litellm";
    const credentialLabel = isLiteLLM ? "Virtual key" : "API key";
    const apiKey = isDuckDuckGo
      ? undefined
      : configData.search[activeProvider].apiKey;
    const redacted = compactJson(
      maskSensitiveParamsForDisplay({ apiKey: apiKey ?? "" }),
    );
    const litellmItems: MenuItem[] = isLiteLLM
      ? [
          {
            label: `Base URL • ${truncate(configData.search.litellm.baseURL ?? "(unset)", 44)}`,
            value: () =>
              promptValue({
                title: "Update LiteLLM base URL",
                label: "Base URL",
                initialValue: configData.search.litellm.baseURL ?? "",
                onSubmit: async (value) => {
                  const nextBaseURL = value.trim();
                  if (!nextBaseURL) {
                    throw new Error("Base URL is required.");
                  }
                  if (
                    updateConfig(
                      {
                        search: {
                          ...config.search,
                          litellm: {
                            ...config.search.litellm,
                            baseURL: nextBaseURL,
                          },
                        },
                      },
                      "Updated LiteLLM base URL.",
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              }),
          },
          {
            label: `Search tool • ${configData.search.litellm.tool ?? "(unset)"}`,
            value: () =>
              promptValue({
                title: "Update LiteLLM search tool",
                label: "Search tool name",
                initialValue: configData.search.litellm.tool ?? "",
                onSubmit: async (value) => {
                  const nextSearchTool = value.trim();
                  if (!nextSearchTool) {
                    throw new Error("Search tool name is required.");
                  }
                  if (
                    updateConfig(
                      {
                        search: {
                          ...config.search,
                          litellm: {
                            ...config.search.litellm,
                            tool: nextSearchTool,
                          },
                        },
                      },
                      "Updated LiteLLM search tool.",
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              }),
          },
        ]
      : [];
    const credentialItems: MenuItem[] = isDuckDuckGo
      ? []
      : [
          {
            label: `${activeProviderLabel} ${credentialLabel.toLowerCase()} • ${truncate(redacted, 44)}`,
            value: () =>
              promptValue({
                title: `Update ${activeProviderLabel} ${credentialLabel.toLowerCase()}`,
                label: credentialLabel,
                credential: true,
                initialValue: apiKey ?? "",
                onSubmit: async (value) => {
                  const nextApiKey = value.trim();
                  if (!nextApiKey) {
                    throw new Error(`${credentialLabel} is required.`);
                  }
                  if (
                    updateConfig(
                      {
                        search: {
                          ...config.search,
                          [activeProvider]: {
                            ...config.search[activeProvider],
                            apiKey: nextApiKey,
                          },
                        },
                      },
                      `Updated ${activeProviderLabel} ${credentialLabel.toLowerCase()}.`,
                    )
                  ) {
                    setPrompt(null);
                  }
                },
              }),
          },
        ];
    const items: MenuItem[] = [
      {
        label: "Enabled",
        checked: configData.search.enabled,
        value: () => {
          if (
            updateConfig(
              {
                search: {
                  ...config.search,
                  enabled: !configData.search.enabled,
                },
              },
              `Search tool ${configData.search.enabled ? "disabled" : "enabled"}.`,
            )
          ) {
            setScreen({ kind: "config-search" });
          }
        },
      },
      {
        label: `Provider • ${activeProviderLabel}`,
        value: () => setScreen({ kind: "config-search-provider" }),
      },
      ...litellmItems,
      ...credentialItems,
      {
        label: "Back",
        value: () => setScreen({ kind: "config-tools" }),
      },
    ];

    return (
      <MenuScreen
        title="Search"
        description="Configure web search provider and credentials."
        items={items}
      />
    );
  };

  const renderMcpStdioEditMenu = () => {
    if (screen.kind !== "mcp-stdio-edit" || !mcpDraft) {
      return null;
    }
    const items: MenuItem[] = [
      ...MCP_STDIO_FIELDS.map((field) => ({
        key: `mcp-stdio:${field.key}`,
        label: `${field.label} • ${formatDraftFieldValue(field, mcpDraft[field.key])}`,
        value: () => editMcpDraftField(field, mcpDraft[field.key] ?? ""),
      })),
      {
        label: "Save",
        value: () => saveMcpStdioDraft(screen.originalName),
      },
      {
        label: "Back",
        value: () => {
          setMcpDraft(null);
          setScreen({ kind: "mcp" });
        },
      },
    ];

    return (
      <MenuScreen
        title={`${screen.originalName ? "Edit" : "Add"} stdio server`}
        description="Select a field to edit, then save when you're done."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderMcpRemoteEditMenu = () => {
    if (screen.kind !== "mcp-remote-edit" || !mcpDraft) {
      return null;
    }
    const fields = [
      ...MCP_REMOTE_BASE_FIELDS,
      ...(isTruthyToggle(mcpDraft.oauthEnabled) ? MCP_REMOTE_OAUTH_FIELDS : []),
    ];
    const items: MenuItem[] = [
      ...fields.map((field) => ({
        key: `mcp-remote:${field.key}`,
        label: `${field.label} • ${formatDraftFieldValue(field, mcpDraft[field.key])}`,
        value: () => {
          if (field.key === "oauthEnabled") {
            updateMcpDraftField(
              field.key,
              isTruthyToggle(mcpDraft[field.key]) ? "no" : "yes",
            );
            return;
          }
          editMcpDraftField(field, mcpDraft[field.key] ?? "");
        },
      })),
      {
        label: "Save",
        value: () =>
          saveMcpRemoteDraft(screen.transportType, screen.originalName),
      },
      {
        label: "Back",
        value: () => {
          setMcpDraft(null);
          setScreen({ kind: "mcp" });
        },
      },
    ];

    return (
      <MenuScreen
        title={`${
          screen.originalName ? "Edit" : "Add"
        } ${screen.transportType} server`}
        description="Select a field to edit, then save when you're done."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderMcpSaveTargetMenu = () => {
    if (screen.kind !== "mcp-save-target") {
      return null;
    }
    const targets = mcpConfig.writableTargets();
    const saveToTarget = (path: string) => {
      try {
        if (screen.transportType === "stdio") {
          const { name, transport } = buildMcpStdioDraft();
          persistMcpTransport(undefined, name, transport, path);
        } else {
          const { name, transport } = buildMcpRemoteDraft(screen.transportType);
          persistMcpTransport(undefined, name, transport, path);
        }
      } catch (error) {
        handleActionError(error);
      }
    };

    const items: MenuItem[] = [
      ...targets.map((target) => ({
        key: `mcp-save-target:${target.path}`,
        label: `${target.scope === "global" ? "Global" : "Project"} • ${formatMcpWriteTargetLabel(target.path)}`,
        value: () => saveToTarget(target.path),
      })),
      {
        label: "Back",
        value: () => setScreen({ kind: "mcp" }),
      },
    ];

    return (
      <MenuScreen
        title="Choose save target"
        description="Select where to save this new MCP server."
        items={items}
        onActionError={handleActionError}
      />
    );
  };

  const renderMcpMenu = () => {
    const serverItems: MenuItem[] = mcpServers.map((server) => {
      const restriction = mcpFileRestriction(server.sourcePath);
      const oauthStatus = restriction
        ? "unsupported"
        : mcpAuthStatuses[server.name];
      return {
        key: `mcp-server:${server.name}`,
        detail:
          restriction ??
          [
            formatMcpScope(server.scope),
            server.transport.type,
            oauthStatus && oauthStatus !== "unsupported"
              ? "OAuth " + oauthStatus
              : "",
            "T Test connection",
          ]
            .filter(Boolean)
            .join(" · "),
        label: `Edit ${server.name} • ${formatMcpScope(server.scope)}${restriction ? " · inactive" : ""} • ${formatMcpServerLabel(
          server.transport,
          oauthStatus,
        )}`,
        boldSubstring: server.name,
        oauthStatus:
          oauthStatus === "authenticated" ||
          oauthStatus === "expired" ||
          oauthStatus === "unauthenticated"
            ? oauthStatus
            : undefined,
        value: () => {
          if (server.transport.type === "stdio") {
            openMcpStdioEditor(server.name, server.transport);
          } else {
            openMcpRemoteEditor(
              server.transport.type,
              server.name,
              server.transport,
            );
          }
        },
      };
    });

    const items: MenuItem[] = [
      {
        label: "Add stdio server",
        value: () => openMcpStdioEditor(),
      },
      {
        label: "Add streamable HTTP server",
        value: () => openMcpRemoteEditor("streamable-http"),
      },
      {
        label: "Add SSE server",
        value: () => openMcpRemoteEditor("sse"),
      },
      ...serverItems,
      {
        label: "Reload from disk",
        value: () => {
          mcpConfig.reload();
          refresh();
          setNotice({
            kind: "info",
            text: "Reloaded merged MCP config from disk.",
          });
        },
      },
      {
        label: "Back",
        value: () => setScreen({ kind: "home" }),
      },
    ];

    return (
      <MenuScreen
        title="MCP servers"
        description="Manage global and project servers. Select a server to edit its connection."
        items={items}
        footerHint={(item) =>
          formatMcpFooterHint(item, mcpServers, mcpAuthStatuses)
        }
        onActionError={handleActionError}
        onShortcut={async (input, item) => {
          const server = findMcpServerFromMenuItem(item, mcpServers);
          if (!server) {
            return;
          }
          const status = mcpAuthStatuses[server.name];
          const key = input.toLowerCase();
          if (["t", "r", "l"].includes(key)) {
            const reason = mcpFileRestriction(server.sourcePath);
            if (reason) {
              handleActionError(Error(reason));
              return;
            }
          }
          if (key === "t") {
            await runTask("Checking " + server.name, async () => {
              mcpManager.reload();
              setSuccess(await mcpManager.testConnection(server.name));
            });
            return;
          }
          if (key === "d") {
            setScreen({
              kind: "mcp-delete-confirm",
              name: server.name,
              sourcePath: server.sourcePath,
              scope: server.scope,
            });
            return;
          }
          if (
            key === "r" &&
            server.transport.type !== "stdio" &&
            status !== "unsupported"
          ) {
            await authenticateMcpServer(server.name);
            return;
          }
          if (
            key === "l" &&
            server.transport.type !== "stdio" &&
            (status === "authenticated" || status === "expired")
          ) {
            await logoutMcpServer(server.name);
          }
        }}
      />
    );
  };

  const skillOverlay = skillPreview ? (
    <DetailPanel
      pages={[
        {
          title: "Skills › " + skillPreview.name,
          body: [
            skillPreview.description || "No description provided.",
            "path" in skillPreview ? skillPreview.path : skillPreview.slug,
          ].join("\n\n"),
        },
      ]}
      onClose={() => setSkillPreview(null)}
    />
  ) : busyMessage ? (
    <BusyScreen message={busyMessage} />
  ) : null;
  const renderSkillsMenu = () => {
    const skillItems: MenuItem[] = installedSkills.map((skill) => {
      const folder = folderNameForSkill(skill);
      return {
        key: "skill:" + folder,
        label: skill.name + (folder !== skill.name ? " · " + folder : ""),
        detail: skill.description || "No description provided.",
        boldSubstring: skill.name,
        value: () => setSkillPreview(skill),
      };
    });

    const items: MenuItem[] = [
      {
        label: "Search catalog and install",
        value: () =>
          promptValue({
            title: "Search skills catalog",
            label: "Query",
            placeholder: "github, slack...",
            onSubmit: async (value) => {
              const query = value.trim();
              if (query.length < 2) {
                throw new Error("Use at least 2 characters to search.");
              }
              setPrompt(null);
              await runTask(`Searching for "${query}"...`, async () => {
                const results = await skills.search(query);
                setSearchResults(results);
                setScreen({ kind: "skills-search-results", query });
                setNotice({
                  kind: "info",
                  text: `Found ${results.length} result${results.length === 1 ? "" : "s"} for "${query}".`,
                });
              });
            },
          }),
      },
      {
        label: "Install from source",
        value: () =>
          promptValue({
            title: "Install skill from source",
            label: "Source",
            placeholder: "owner/repo, GitHub URL, or local path",
            onSubmit: async (value) => {
              const source = value.trim();
              if (!source) {
                throw new Error("Source is required.");
              }
              setPrompt(null);
              await runTask(`Installing ${source}...`, async () => {
                await skills.install(source);
                await refreshSkills("Refreshing installed skills...");
                setSuccess(`Installed skill from "${source}".`);
              });
            },
          }),
      },
      ...skillItems,
      {
        label: "Refresh installed skills",
        value: () => {
          void refreshSkills("Refreshing installed skills...");
        },
      },
      {
        label: "Back",
        value: () => setScreen({ kind: "home" }),
      },
    ];

    return (
      <MenuScreen
        title={"Skills · " + installedSkills.length + " installed"}
        overlay={skillOverlay}
        filterable={installedSkills.length > 0}
        description="Search the catalog or review installed skills."
        footerHint={(item) =>
          item?.key?.startsWith("skill:")
            ? "Enter Details · D Remove · Esc Back"
            : "↑↓ Move · Enter Select · Esc Back"
        }
        onShortcut={(key, item) => {
          if (key.toLowerCase() !== "d" || !item?.key?.startsWith("skill:"))
            return;
          const skill = installedSkills.find(
            (s) => "skill:" + folderNameForSkill(s) === item.key,
          );
          if (skill)
            setScreen({
              kind: "skills-delete-confirm",
              folder: folderNameForSkill(skill),
              displayName: skill.name,
            });
        }}
        items={items}
      />
    );
  };

  const renderMcpDeleteConfirm = () => {
    if (screen.kind !== "mcp-delete-confirm") {
      return null;
    }
    const { name, sourcePath, scope } = screen;
    return (
      <Confirmation
        title="Delete MCP server?"
        description={formatMcpDeleteDescription(name, sourcePath, scope)}
        cancelLabel="Keep server"
        onCancel={() => setScreen({ kind: "mcp" })}
        confirmLabel={`Remove from ${formatMcpScope(scope)} mcp.json`}
        onConfirm={() => {
          try {
            mcpConfig.removeFromPath(sourcePath, name);
            refresh();
            setSuccess(
              `Deleted MCP server "${name}" from ${formatMcpScope(scope)} mcp.json.`,
            );
          } catch (error) {
            handleActionError(error);
          }
          setScreen({ kind: "mcp" });
        }}
        onActionError={handleActionError}
      />
    );
  };

  const renderSkillsDeleteConfirm = () => {
    if (screen.kind !== "skills-delete-confirm") {
      return null;
    }
    const { folder, displayName } = screen;
    return (
      <Confirmation
        title="Remove skill?"
        description={`Uninstall "${displayName}" (${folder}) from ~/.hooman/skills?`}
        cancelLabel="Keep skill"
        onCancel={() => setScreen({ kind: "skills" })}
        confirmLabel={"Uninstall"}
        onConfirm={async () => {
          await runTask(`Removing ${displayName}...`, async () => {
            await skills.delete(folder);
            await refreshSkills("Refreshing installed skills...");
            setSuccess(`Removed skill "${displayName}".`);
          });
          setScreen({ kind: "skills" });
        }}
      />
    );
  };

  const renderSearchResults = () => {
    const items: MenuItem[] = [
      ...searchResults.map((result) => {
        const local = installedSkills.find(
          (skill) =>
            folderNameForSkill(skill) === result.slug.split("@").at(-1),
        );
        return {
          key: result.slug,
          detail: [result.source, result.description]
            .filter(Boolean)
            .join(" · "),
          label: truncate(
            (local ? "Local match · " : "") +
              result.name +
              " · " +
              result.installs.toLocaleString() +
              " installs",
            100,
          ),
          boldSubstring: result.name,
          value: () => {
            if (local) {
              setSkillPreview(local);
              return;
            }
            const source = result.slug || result.source;
            void runTask(`Installing ${result.name}...`, async () => {
              await skills.install(source);
              await refreshSkills("Refreshing installed skills...");
              setScreen({ kind: "skills" });
              setSuccess(`Installed "${result.name}".`);
            });
          },
        };
      }),
      {
        label: "Back",
        value: () => setScreen({ kind: "skills" }),
      },
    ];

    return (
      <MenuScreen
        overlay={skillOverlay}
        footerHint={(item) =>
          item?.key
            ? "D Description · Enter " +
              (installedSkills.some(
                (skill) =>
                  folderNameForSkill(skill) === item.key?.split("@").at(-1),
              )
                ? "Open local"
                : "Install") +
              " · Esc Back"
            : "Enter Back · Esc Back"
        }
        onShortcut={async (key, item) => {
          if (key.toLowerCase() !== "d") return;
          const result = searchResults.find(
            (entry) => entry.slug === item?.key,
          );
          if (!result) return;
          await runTask("Loading " + result.name + "…", async () => {
            const updated = {
              ...result,
              description: await skills.describe(result),
            };
            setSearchResults((list) =>
              list.map((entry) =>
                entry.slug === result.slug ? updated : entry,
              ),
            );
            setSkillPreview(updated);
          });
        }}
        title={`Search Results • "${screen.kind === "skills-search-results" ? screen.query : ""}"`}
        description={
          searchResults.length
            ? "Enter installs a skill or opens the matching local folder’s details."
            : "No matches. Go back and try another search."
        }
        items={items}
      />
    );
  };

  const body = (() => {
    if (
      busyMessage &&
      screen.kind !== "skills" &&
      screen.kind !== "skills-search-results"
    ) {
      return <BusyScreen message={busyMessage} />;
    }
    if (prompt) {
      return <PromptForm prompt={prompt} onSubmit={handlePromptSubmit} />;
    }
    switch (screen.kind) {
      case "home":
        return renderHome();
      case "config-suggestions":
        return (
          <MenuScreen
            title="Prompt suggestions"
            description="Suggestions use the active model and may incur usage charges."
            initialIndex={suggestionModes.indexOf(configData.suggestions)}
            items={suggestionModes.map((mode) => ({
              key: mode,
              label: suggestionLabels[mode],
              choice: configData.suggestions === mode,
              detail: suggestionDescriptions[mode],
              value: () => {
                if (
                  mode === configData.suggestions ||
                  updateConfig(
                    { suggestions: mode },
                    "Updated prompt suggestions.",
                  )
                )
                  setScreen({ kind: "config-general" });
              },
            }))}
            onActionError={handleActionError}
            footerHint="↑↓ Move · Enter Save · Esc Back"
          />
        );
      case "config-general":
        return renderGeneralMenu();
      case "config":
        return renderConfigMenu();
      case "config-providers":
        return renderProvidersMenu();
      case "config-provider-create":
        return renderProviderCreateMenu();
      case "config-provider-create-type":
        return renderProviderAddTypeMenu();

      case "config-provider-edit":
        return renderProviderEditMenu();
      case "config-provider-type":
        return renderProviderTypeMenu();
      case "config-provider-openai-api":
        return renderOpenAIApiMenu();
      case "config-provider-prompt-cache":
        return renderPromptCacheMenu();
      case "config-provider-delete-confirm":
        return renderProviderDeleteConfirm();
      case "config-llms":
        return renderLlmsMenu();
      case "config-llm-create":
        return renderLlmCreateMenu();
      case "config-llm-create-provider":
        return renderLlmCreateProviderMenu();
      case "config-llm-edit":
        return renderLlmEditMenu();
      case "config-llm-provider":
        return renderLlmProviderMenu();
      case "config-llm-delete-confirm":
        return renderLlmDeleteConfirm();
      case "config-prompts":
        return renderPromptsConfigMenu();
      case "config-tools":
        return renderToolsConfigMenu();
      case "config-voice":
        return (
          <VoiceSettings
            expansion={expansion}
            config={config}
            page={screen.page}
            openPage={(page) =>
              setScreen({
                kind: "config-voice",
                page,
              })
            }
            openProviders={() => setScreen({ kind: "config-providers" })}
            voiceDraft={voiceDraft}
            setVoiceDraft={setVoiceDraft}
            setPrompt={setPrompt}
            updateConfig={updateConfig}
            setError={setError}
            onBack={() =>
              setScreen({
                kind:
                  screen.page && screen.page in modelGroups ? "config" : "home",
              })
            }
          />
        );
      case "config-search":
        return renderSearchConfigMenu();
      case "config-search-provider":
        return renderSearchProviderMenu();
      case "mcp":
        return renderMcpMenu();
      case "mcp-save-target":
        return renderMcpSaveTargetMenu();
      case "mcp-stdio-edit":
        return renderMcpStdioEditMenu();
      case "mcp-remote-edit":
        return renderMcpRemoteEditMenu();
      case "mcp-delete-confirm":
        return renderMcpDeleteConfirm();
      case "skills":
        return renderSkillsMenu();
      case "skills-delete-confirm":
        return renderSkillsDeleteConfirm();
      case "skills-search-results":
        return renderSearchResults();
      default:
        return null;
    }
  })();

  return (
    <Box flexDirection="column" width="100%" paddingX={1}>
      {notice ? (
        <Box marginTop={1}>
          <Text color={noticeColor(notice.kind)}>{notice.text}</Text>
        </Box>
      ) : null}

      <SettingsPath.Provider
        value={
          screen.kind === "config-voice" && screen.page
            ? screen.page in modelGroups
              ? "Settings › Models" +
                (voiceDraft
                  ? " › " + modelGroups[screen.page as ModelGroup]
                  : "")
              : "Settings › Voice"
            : settingsPath(screen.kind)
        }
      >
        {body}
      </SettingsPath.Provider>
    </Box>
  );
}

function settingsPath(kind: Screen["kind"]) {
  if (kind === "home") return "";
  if (kind === "config-providers" || kind === "config-llms")
    return "Settings › Models";
  if (kind.startsWith("config-provider-"))
    return "Settings › Models › Providers";
  if (kind.startsWith("config-llm-")) return "Settings › Models › LLMs";
  if (kind.startsWith("mcp-")) return "Settings › MCP";
  if (kind.startsWith("skills-")) return "Settings › Skills";
  if (kind === "config-search-provider") return "Settings › Search";
  return "Settings";
}
function formatMcpServerLabel(
  transport: Stdio | StreamableHttp | Sse,
  status: McpAuthStatus | undefined,
): string {
  const summary = transportSummary(transport);
  if (
    (status === "expired" || status === "unauthenticated") &&
    summary.endsWith(" • oauth")
  ) {
    return `${summary.slice(0, -" • oauth".length)} • oauth needed`;
  }
  return summary;
}

function findMcpServerFromMenuItem(
  item: MenuItem | undefined,
  servers: Array<{
    name: string;
    transport: Stdio | StreamableHttp | Sse;
    sourcePath: string;
    scope: McpConfigScope;
  }>,
): {
  name: string;
  transport: Stdio | StreamableHttp | Sse;
  sourcePath: string;
  scope: McpConfigScope;
} | null {
  if (!item?.key?.startsWith("mcp-server:")) {
    return null;
  }
  const serverName = item.key.slice("mcp-server:".length);
  return servers.find((server) => server.name === serverName) ?? null;
}

function formatMcpFooterHint(
  item: MenuItem | undefined,
  servers: Array<{
    name: string;
    transport: Stdio | StreamableHttp | Sse;
    sourcePath: string;
    scope: McpConfigScope;
  }>,
  statuses: Record<string, McpAuthStatus>,
): string {
  const server = findMcpServerFromMenuItem(item, servers);
  const status = server ? statuses[server.name] : undefined;
  const parts = [server ? "Enter Edit" : "Enter Select"];
  if (
    server &&
    !mcpFileRestriction(server.sourcePath) &&
    server.transport.type !== "stdio" &&
    status !== "unsupported"
  ) {
    parts.push(status === "authenticated" ? "R Sign in again" : "R Sign in");
    if (status === "authenticated" || status === "expired") {
      parts.push("L Sign out");
    }
  }
  if (server) {
    parts.push("D Delete");
  }
  parts.push("Esc Back");
  return parts.join(" · ");
}
