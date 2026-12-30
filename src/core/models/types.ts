import { connectionOptions } from "./connections.js";
import { z } from "zod";

export enum LlmProvider {
  Anthropic = "anthropic",
  Azure = "azure",
  Bedrock = "bedrock",
  Google = "google",
  Groq = "groq",
  LlamaCpp = "llama-cpp",
  Minimax = "minimax",
  Mlx = "mlx",
  Moonshot = "moonshot",
  Ollama = "ollama",
  OpenAI = "openai",
  OpenRouter = "openrouter",
  Xai = "xai",
}

export type OpenAIApi = "chat" | "responses";
export type ReasoningEffort = "minimal" | "low" | "medium" | "high";

/** Token budgets for sessions with an explicit effort level. */
export const REASONING_BUDGET_TOKENS: Record<ReasoningEffort, number> = {
  minimal: 1024,
  low: 2048,
  medium: 4096,
  high: 8192,
};

/** Model settings override the in-process llama.cpp provider defaults. */
export type LlamaCppRuntimeOptions = {
  /** Layers to offload to the GPU. Omit for automatic placement. */
  gpuLayers?: number;
  /** Omit to let llama.cpp choose based on hardware and model support. */
  flashAttention?: boolean;
};

export type LlmOptions = LlamaCppRuntimeOptions & {
  model: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  /**
   * Context size in tokens for this model. Only honored by the local
   * `llama-cpp` and `mlx` providers (overrides the provider-level
   * `context`); other providers ignore it. For llama-cpp it sizes the
   * actual llama.cpp context; for mlx (where MLX allocates KV state
   * dynamically) it declares the model's usable window. Both feed the
   * context-usage gauge, taking precedence over the models.dev catalog
   * (an explicit `metadata.context` still wins).
   */
  context?: number;
};

/**
 * Per-million-token USD prices for a model. `cache/m` is the cached-input
 * (cache read) price. Missing cache read/write prices are derived from the
 * models.dev catalog's cache-to-input ratios (scaled to `input/m`), falling
 * back to the `input/m` rate when the catalog has no match.
 */
export type LlmMetadataCosts = {
  "input/m": number;
  "cache/m"?: number;
  "output/m": number;
};

/**
 * Optional metadata on a named LLM. `name` is the model identifier used to
 * look the model up on models.dev (defaults to `options.model` when
 * `metadata` is omitted entirely); `context`/`costs`/`modality` override
 * whatever the models.dev catalog resolves.
 */
export type LlmInputModality = {
  text?: boolean;
  image?: boolean;
  pdf?: boolean;
  audio?: boolean;
  video?: boolean;
};

export type LlmMetadata = {
  name: string;
  context?: number;
  costs?: LlmMetadataCosts;
  modality?: LlmInputModality;
};

export type AnthropicProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

export type AzureProviderOptions = {
  resourceName?: string;
  baseURL?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  apiVersion?: string;
  useDeploymentBasedUrls?: boolean;
};

export type BedrockProviderOptions = {
  region?: string;
  /** Named profile from `~/.aws/credentials` / `~/.aws/config` (default chain when omitted). */
  profile?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  apiKey?: string;
};

export type GoogleProviderOptions = {
  auth?: "apiKey" | "adc";
  project?: string;
  location?: string;
  apiKey?: string;
};

export type GroqProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

export type LlamaCppProviderOptions = LlamaCppRuntimeOptions & {
  /**
   * Hugging Face access token used when downloading GGUF weights from the Hub
   * (gated/private repos). Falls back to the `HF_TOKEN` env var when unset.
   */
  hfToken?: string;
  /**
   * GPU backend forwarded to node-llama-cpp's `getLlama`. Defaults to
   * `"auto"` when unset. Set `false` to force CPU-only inference.
   */
  gpu?: "auto" | "metal" | "cuda" | "vulkan" | false;
  /**
   * Context size in tokens for the llama.cpp context. Per-LLM
   * `options.context` takes precedence; when both are omitted,
   * node-llama-cpp adapts it to the model's training context and free memory.
   */
  context?: number;
  /**
   * Reuse live KV state and project-local prefix and session snapshots on disk.
   * Disabled when omitted or false. Setup explicitly sets this to `true`.
   */
  promptCache?: boolean;
};

export type MinimaxProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

/**
 * Sizing for mlex's internal prompt-cache pool (LRU + idle-TTL eviction,
 * keyed by longest exact-prefix match on token ids), applied once when the
 * model is loaded. All fields are optional overrides of mlex's own
 * defaults (`maxEntries` 16, `ttl` 300s, `minTokens` 8).
 */
export type MlxPromptCacheConfig = {
  minTokens?: number;
  maxEntries?: number;
  /** Logical limit for retained KV state. Zero disables in-memory retention. */
  maxBytes?: number;
  /** Allow private, project-local text snapshots across restarts. */
  persist?: boolean;
  ttl?: number;
};

export type MlxProviderOptions = {
  /**
   * Hugging Face access token used when downloading MLX-format weights from
   * the Hub (gated/private repos). Falls back to the `HF_TOKEN` env var when
   * unset.
   */
  hfToken?: string;
  /**
   * Default context size in tokens for this provider's models. MLX
   * allocates KV state dynamically, so this doesn't size an allocation —
   * it declares the usable window for the context-usage gauge. Per-LLM
   * `options.context` takes precedence.
   */
  context?: number;
  /**
   * Whether turns may reuse KV state from mlex's internal prompt-cache
   * pool (prefix matching against previous calls), applied once when the
   * model is loaded. `undefined`, `null`, and `false` all disable caching
   * entirely; an object (even `{}`) enables it, optionally overriding
   * mlex's own pool-sizing defaults via its fields.
   */
  promptCache?: MlxPromptCacheConfig | false | null;
};

export type MoonshotProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

export type OllamaProviderOptions = {
  baseURL?: string;
};

export type OpenAIProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  /**
   * Which OpenAI-compatible API surface to use.
   * - `responses` (default): OpenAI Responses API. Streams reasoning/thinking
   *   (`response.reasoning_summary_text.delta`) so it shows up in the UI.
   * - `chat`: Chat Completions. Use for OpenAI-compatible MaaS/proxies that do
   *   not implement the Responses API. Reasoning is NOT surfaced in this mode:
   *   the SDK's Chat adapter drops `reasoning_content`. For a MaaS/proxy that
   *   only exposes thinking via chat `reasoning_content` (e.g. Kimi/Moonshot),
   *   route it through the `moonshot` or `openrouter` provider instead, which
   *   use the reasoning-aware openai-compatible adapter.
   */
  api?: OpenAIApi;
};

export type OpenRouterProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

export type XaiProviderOptions = {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
};

export type ProviderOptions =
  | AnthropicProviderOptions
  | AzureProviderOptions
  | BedrockProviderOptions
  | GoogleProviderOptions
  | GroqProviderOptions
  | LlamaCppProviderOptions
  | MinimaxProviderOptions
  | MlxProviderOptions
  | MoonshotProviderOptions
  | OllamaProviderOptions
  | OpenAIProviderOptions
  | OpenRouterProviderOptions
  | XaiProviderOptions;

const NonEmptyStringSchema = z.string().min(1);
const HeadersSchema = z.record(z.string(), z.string()).optional();

export const OpenAIApiSchema = z.enum(["chat", "responses"]);
const llamaCppRuntimeFields = {
  gpuLayers: z.number().int().nonnegative().optional(),
  flashAttention: z.boolean().optional(),
};

export const LlmOptionsSchema = z
  .object({
    ...llamaCppRuntimeFields,
    model: NonEmptyStringSchema,
    temperature: z.number().finite().optional(),
    topP: z.number().finite().optional(),
    maxTokens: z.number().int().positive().optional(),
    context: z.number().int().positive().optional(),
  })
  .strict();

export const LlmMetadataCostsSchema = z
  .object({
    "input/m": z.number().nonnegative(),
    "cache/m": z.number().nonnegative().optional(),
    "output/m": z.number().nonnegative(),
  })
  .strict();

export const LlmInputModalitySchema = z
  .object({
    text: z.boolean().optional(),
    image: z.boolean().optional(),
    pdf: z.boolean().optional(),
    audio: z.boolean().optional(),
    video: z.boolean().optional(),
  })
  .strict();

export const LlmMetadataSchema = z
  .object({
    name: NonEmptyStringSchema,
    context: z.number().int().positive().optional(),
    costs: LlmMetadataCostsSchema.optional(),
    modality: LlmInputModalitySchema.optional(),
  })
  .strict();

export const AnthropicProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const AzureProviderOptionsSchema = z
  .object({
    resourceName: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    apiKey: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
    apiVersion: NonEmptyStringSchema.optional(),
    useDeploymentBasedUrls: z.boolean().optional(),
  })
  .strict();

export const BedrockProviderOptionsSchema = z
  .object({
    region: NonEmptyStringSchema.optional(),
    profile: NonEmptyStringSchema.optional(),
    accessKeyId: NonEmptyStringSchema.optional(),
    secretAccessKey: NonEmptyStringSchema.optional(),
    sessionToken: NonEmptyStringSchema.optional(),
    apiKey: NonEmptyStringSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasAccessKeyId = value.accessKeyId !== undefined;
    const hasSecretAccessKey = value.secretAccessKey !== undefined;
    if (hasAccessKeyId !== hasSecretAccessKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "`accessKeyId` and `secretAccessKey` must be provided together.",
      });
    }
  });

export const GoogleProviderOptionsSchema = z
  .strictObject({
    auth: z.enum(["apiKey", "adc"]).optional(),
    project: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/, "Use a Google Cloud project ID.")
      .optional(),
    location: z
      .string()
      .regex(/^[a-z0-9-]+$/, "Use global or a Google Cloud region.")
      .optional(),
    apiKey: NonEmptyStringSchema.optional(),
  })
  .refine(
    (o) => o.auth !== "adc" || (!!o.project && !o.apiKey),
    "Google ADC needs a project ID and no API key.",
  );

export const GroqProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const LlamaCppProviderOptionsSchema = z
  .object({
    hfToken: NonEmptyStringSchema.optional(),
    gpu: z
      .union([z.enum(["auto", "metal", "cuda", "vulkan"]), z.literal(false)])
      .optional(),
    context: z.number().int().positive().optional(),
    ...llamaCppRuntimeFields,
    promptCache: z.boolean().optional(),
  })
  .strict();

export const MinimaxProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const MlxPromptCacheConfigSchema = z
  .object({
    minTokens: z.number().int().nonnegative().optional(),
    maxBytes: z.number().int().nonnegative().optional(),
    persist: z.boolean().optional(),
    maxEntries: z.number().int().positive().optional(),
    ttl: z.number().int().positive().optional(),
  })
  .strict();

export const MlxProviderOptionsSchema = z
  .object({
    hfToken: NonEmptyStringSchema.optional(),
    context: z.number().int().positive().optional(),
    promptCache: z
      .union([MlxPromptCacheConfigSchema, z.literal(false), z.null()])
      .optional(),
  })
  .strict();

export const MoonshotProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const OllamaProviderOptionsSchema = z
  .object({
    baseURL: NonEmptyStringSchema.optional(),
  })
  .strict();

export const OpenAIProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
    api: OpenAIApiSchema.optional(),
  })
  .strict();

export const OpenRouterProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const XaiProviderOptionsSchema = z
  .object({
    apiKey: NonEmptyStringSchema.optional(),
    baseURL: NonEmptyStringSchema.optional(),
    headers: HeadersSchema,
  })
  .strict();

export const ProviderOptionsSchemas = {
  [LlmProvider.Anthropic]: AnthropicProviderOptionsSchema,
  [LlmProvider.Azure]: AzureProviderOptionsSchema,
  [LlmProvider.Bedrock]: BedrockProviderOptionsSchema,
  [LlmProvider.Google]: GoogleProviderOptionsSchema,
  [LlmProvider.Groq]: GroqProviderOptionsSchema,
  [LlmProvider.LlamaCpp]: LlamaCppProviderOptionsSchema,
  [LlmProvider.Minimax]: MinimaxProviderOptionsSchema,
  [LlmProvider.Mlx]: MlxProviderOptionsSchema,
  [LlmProvider.Moonshot]: MoonshotProviderOptionsSchema,
  [LlmProvider.Ollama]: OllamaProviderOptionsSchema,
  [LlmProvider.OpenAI]: OpenAIProviderOptionsSchema,
  [LlmProvider.OpenRouter]: OpenRouterProviderOptionsSchema,
  [LlmProvider.Xai]: XaiProviderOptionsSchema,
} as const;

export const NamedProviderConfigSchema = z.discriminatedUnion("provider", [
  z.strictObject({
    name: NonEmptyStringSchema,
    provider: z.literal("deepgram"),
    options: connectionOptions.deepgram,
  }),
  z.strictObject({
    name: NonEmptyStringSchema,
    provider: z.literal("elevenlabs"),
    options: connectionOptions.elevenlabs,
  }),
  z.strictObject({
    name: NonEmptyStringSchema,
    provider: z.literal("typesafe"),
    options: connectionOptions.typesafe,
  }),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Anthropic),
      options: AnthropicProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Azure),
      options: AzureProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Bedrock),
      options: BedrockProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Google),
      options: GoogleProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Groq),
      options: GroqProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.LlamaCpp),
      options: LlamaCppProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Minimax),
      options: MinimaxProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Mlx),
      options: MlxProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Moonshot),
      options: MoonshotProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Ollama),
      options: OllamaProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.OpenAI),
      options: OpenAIProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.OpenRouter),
      options: OpenRouterProviderOptionsSchema,
    })
    .strict(),
  z
    .object({
      name: NonEmptyStringSchema,
      provider: z.literal(LlmProvider.Xai),
      options: XaiProviderOptionsSchema,
    })
    .strict(),
]);

export const NamedLlmConfigSchema = z
  .object({
    name: NonEmptyStringSchema,
    provider: NonEmptyStringSchema,
    options: LlmOptionsSchema,
    metadata: LlmMetadataSchema.nullish(),
    default: z.boolean().default(false),
    goal: z.boolean().optional(),
  })
  .strict();

export type NamedProviderConfig = z.infer<typeof NamedProviderConfigSchema>;
export type NamedLlmConfig = z.infer<typeof NamedLlmConfigSchema>;
