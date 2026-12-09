import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import {
  LlmProvider,
  type LlmMetadata,
  type LlmOptions,
  type NamedLlmConfig,
  type NamedProviderConfig,
  type ProviderOptions,
  NamedLlmConfigSchema,
  NamedProviderConfigSchema,
} from "./models/types.js";

const SearchProviderSchema = z.enum([
  "brave",
  "duckduckgo",
  "exa",
  "firecrawl",
  "litellm",
  "serper",
  "tavily",
]);

const CompactionPartialSchema = z.object({
  ratio: z.number().min(0).max(1).optional(),
  keep: z.number().int().nonnegative().optional(),
});

const ReasoningDisplaySchema = z.enum(["collapsed", "full"]);

const ToolTogglePartialSchema = z.object({
  enabled: z.boolean().optional(),
});

const PromptsPartialSchema = z.object({
  behaviour: z.boolean().optional(),
  communication: z.boolean().optional(),
  execution: z.boolean().optional(),
  guardrails: z.boolean().optional(),
});

const SubagentsPartialSchema = z.object({
  enabled: z.boolean().optional(),
});

const SearchPartialSchema = z.object({
  enabled: z.boolean().optional(),
  provider: SearchProviderSchema.optional(),
  brave: z.object({ apiKey: z.string().min(1).optional() }).optional(),
  duckduckgo: z.object({}).optional(),
  exa: z.object({ apiKey: z.string().min(1).optional() }).optional(),
  firecrawl: z.object({ apiKey: z.string().min(1).optional() }).optional(),
  litellm: z
    .object({
      baseURL: z.string().min(1).optional(),
      apiKey: z.string().min(1).optional(),
      tool: z.string().min(1).optional(),
    })
    .optional(),
  serper: z.object({ apiKey: z.string().min(1).optional() }).optional(),
  tavily: z.object({ apiKey: z.string().min(1).optional() }).optional(),
});

const DaemonSessionsPartialSchema = z.object({
  max: z.number().int().positive().optional(),
  timeout: z.number().int().nonnegative().optional(),
});

const DaemonMcproxyPartialSchema = z.object({
  port: z.number().int().min(0).max(65535).optional(),
});

const DEFAULT_DISCOVERY = {
  skillPaths: [
    ".cursor/skills",
    ".claude/skills",
    ".agents/skills",
    ".hooman/skills",
  ] as string[],
  instructionCompat: false,
};

const DiscoveryPartialSchema = z.object({
  skillPaths: z.array(z.string().trim().min(1)).optional(),
  instructionCompat: z.boolean().optional(),
});

export const MODEL_TIERS = [
  "fast",
  "balanced",
  "deep",
  "local",
  "extraction",
] as const;

export type ModelTier = (typeof MODEL_TIERS)[number];

const RoutingPartialSchema = z.object({
  fast: z.string().trim().min(1).optional(),
  balanced: z.string().trim().min(1).optional(),
  deep: z.string().trim().min(1).optional(),
  local: z.string().trim().min(1).optional(),
  extraction: z.string().trim().min(1).optional(),
});

const DaemonPartialSchema = z.object({
  sessions: DaemonSessionsPartialSchema.optional(),
  mcproxy: DaemonMcproxyPartialSchema.optional(),
});

const ToolsPartialSchema = z.object({
  todo: ToolTogglePartialSchema.optional(),
  fetch: ToolTogglePartialSchema.optional(),
  filesystem: ToolTogglePartialSchema.optional(),
  shell: ToolTogglePartialSchema.optional(),
  sleep: ToolTogglePartialSchema.optional(),
  browser: ToolTogglePartialSchema.optional(),
  subagents: SubagentsPartialSchema.optional(),
});

const DEFAULT_COMPACTION = { ratio: 0.75, keep: 5 } as const;
const DEFAULT_DAEMON = {
  sessions: { max: 10, timeout: 300_000 },
} as const;
const DEFAULT_REASONING = "collapsed" as const;
const DEFAULT_PROMPTS = {
  behaviour: true,
  communication: true,
  execution: true,
  guardrails: true,
} as const;

const ConfigSchema = z
  .object({
    name: z.string().min(1),
    providers: z.array(NamedProviderConfigSchema),
    llms: z.array(NamedLlmConfigSchema).min(1),
    search: SearchPartialSchema.nullish(),
    prompts: PromptsPartialSchema.nullish(),
    tools: ToolsPartialSchema.nullish(),
    compaction: CompactionPartialSchema.nullish(),
    reasoning: ReasoningDisplaySchema.nullish(),
    daemon: DaemonPartialSchema.nullish(),
    discovery: DiscoveryPartialSchema.nullish(),
    routing: RoutingPartialSchema.nullish(),
  })
  .superRefine((input, ctx) => {
    const seenProviders = new Set<string>();
    for (const provider of input.providers) {
      if (seenProviders.has(provider.name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate provider name: "${provider.name}".`,
          path: ["providers"],
        });
        continue;
      }
      seenProviders.add(provider.name);
    }

    for (const llm of input.llms) {
      if (!seenProviders.has(llm.provider)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `LLM "${llm.name}" references unknown provider "${llm.provider}".`,
          path: ["llms"],
        });
      }
    }
  })
  .transform((input) => ({
    name: input.name,
    providers: input.providers,
    llms: input.llms,
    search: {
      enabled: input.search?.enabled ?? true,
      provider: input.search?.provider ?? "duckduckgo",
      brave: { apiKey: input.search?.brave?.apiKey },
      duckduckgo: {},
      exa: { apiKey: input.search?.exa?.apiKey },
      firecrawl: { apiKey: input.search?.firecrawl?.apiKey },
      litellm: {
        baseURL: input.search?.litellm?.baseURL,
        apiKey: input.search?.litellm?.apiKey,
        tool: input.search?.litellm?.tool,
      },
      serper: { apiKey: input.search?.serper?.apiKey },
      tavily: { apiKey: input.search?.tavily?.apiKey },
    },
    prompts: {
      behaviour: input.prompts?.behaviour ?? DEFAULT_PROMPTS.behaviour,
      communication:
        input.prompts?.communication ?? DEFAULT_PROMPTS.communication,
      execution: input.prompts?.execution ?? DEFAULT_PROMPTS.execution,
      guardrails: input.prompts?.guardrails ?? DEFAULT_PROMPTS.guardrails,
    },
    tools: {
      todo: { enabled: input.tools?.todo?.enabled ?? true },
      fetch: { enabled: input.tools?.fetch?.enabled ?? true },
      filesystem: { enabled: input.tools?.filesystem?.enabled ?? true },
      shell: { enabled: input.tools?.shell?.enabled ?? true },
      sleep: { enabled: input.tools?.sleep?.enabled ?? true },
      browser: { enabled: input.tools?.browser?.enabled ?? false },
      subagents: {
        enabled: input.tools?.subagents?.enabled ?? true,
      },
    },
    compaction: {
      ratio: input.compaction?.ratio ?? DEFAULT_COMPACTION.ratio,
      keep: input.compaction?.keep ?? DEFAULT_COMPACTION.keep,
    },
    reasoning: input.reasoning ?? DEFAULT_REASONING,
    daemon: {
      sessions: {
        max: input.daemon?.sessions?.max ?? DEFAULT_DAEMON.sessions.max,
        timeout:
          input.daemon?.sessions?.timeout ?? DEFAULT_DAEMON.sessions.timeout,
      },
      mcproxy: {
        port: input.daemon?.mcproxy?.port,
      },
    },
    discovery: {
      skillPaths: input.discovery?.skillPaths ?? [
        ...DEFAULT_DISCOVERY.skillPaths,
      ],
      instructionCompat:
        input.discovery?.instructionCompat ??
        DEFAULT_DISCOVERY.instructionCompat,
    },
    routing: {
      fast: input.routing?.fast,
      balanced: input.routing?.balanced,
      deep: input.routing?.deep,
      local: input.routing?.local,
      extraction: input.routing?.extraction,
    },
  }));

const ConfigOverlaySchema = z
  .object({
    name: z.string().min(1).optional(),
    providers: z.array(NamedProviderConfigSchema).optional(),
    llms: z.array(NamedLlmConfigSchema).optional(),
    search: SearchPartialSchema.optional(),
    prompts: PromptsPartialSchema.optional(),
    tools: ToolsPartialSchema.optional(),
    compaction: CompactionPartialSchema.optional(),
    reasoning: ReasoningDisplaySchema.optional(),
    daemon: DaemonPartialSchema.optional(),
    discovery: DiscoveryPartialSchema.optional(),
    routing: RoutingPartialSchema.optional(),
  })
  .strict();

export type ConfigData = z.infer<typeof ConfigSchema>;
type ConfigOverlay = z.infer<typeof ConfigOverlaySchema>;
export type ProviderConfig = ProviderOptions;
export type ConfigUpdateResult = { ok: true } | { ok: false; error: string };
export type LlmConfig = {
  provider: LlmProvider;
  providerOptions: ProviderOptions;
  llmOptions: LlmOptions;
  metadata?: LlmMetadata | null;
};
export type ResolvedNamedLlmConfig = {
  name: string;
  provider: LlmProvider;
  providerOptions: ProviderOptions;
  llmOptions: LlmOptions;
  metadata?: LlmMetadata | null;
  default: boolean;
};
export type CompactionConfig = ConfigData["compaction"];
export type ReasoningDisplay = ConfigData["reasoning"];
export type PromptsConfig = ConfigData["prompts"];
export type SearchConfig = ConfigData["search"];
export type ToolsConfig = ConfigData["tools"];
export type DaemonConfig = ConfigData["daemon"];
export type DiscoveryConfig = ConfigData["discovery"];
export type RoutingConfig = ConfigData["routing"];
export type ConfigOptions = {
  overlayPaths?: readonly string[];
};

const defaultConfigData = (): ConfigData => ({
  name: "Hooman",
  providers: [
    {
      name: "llama.cpp",
      provider: LlmProvider.LlamaCpp,
      options: {},
    },
    {
      name: "mlx",
      provider: LlmProvider.Mlx,
      // `promptCache: {}` enables mlex's prompt-cache pool with its own
      // sizing defaults (16 entries, 300s TTL, 8-token minimum); omitting
      // `promptCache` disables caching entirely.
      options: { promptCache: {} },
    },
  ],
  llms: [
    {
      // The unsloth conversion, not Google's official
      // `google/gemma-4-E2B-it-qat-q4_0-gguf`: that GGUF ships a malformed
      // metadata entry (empty key) that llama.cpp's parser rejects with
      // `GGML_ASSERT(!key.empty())`, aborting the process.
      name: "Gemma 4 E2B (llama.cpp)",
      provider: "llama.cpp",
      options: {
        model: "unsloth/gemma-4-E2B-it-GGUF:Q4_K_M",
        context: 131072,
      },
      default: false,
    },
    {
      name: "Qwen3.5 2B (llama.cpp)",
      provider: "llama.cpp",
      options: {
        model: "unsloth/Qwen3.5-2B-MTP-GGUF:Q4_K_M",
        context: 262144,
      },
      default: false,
    },
    // The MLX entries below are Apple Silicon + macOS 26+ only (prebuilt
    // mlex.js binaries); other platforms fail at load time if selected.
    // MLX allocates KV state dynamically, so `context` declares each
    // model's usable window (its full training window per config.json's
    // max_position_embeddings) for the context-usage gauge.
    {
      name: "Gemma 4 E2B (MLX)",
      provider: "mlx",
      options: {
        model: "mlx-community/gemma-4-e2b-it-OptiQ-4bit",
        context: 131072,
      },
      default: false,
    },
    {
      name: "Qwen3.5 2B (MLX)",
      provider: "mlx",
      options: {
        model: "mlx-community/Qwen3.5-2B-OptiQ-4bit",
        context: 262144,
      },
      default: false,
    },
  ],
  search: {
    enabled: true,
    provider: "duckduckgo",
    brave: { apiKey: undefined },
    duckduckgo: {},
    exa: { apiKey: undefined },
    firecrawl: { apiKey: undefined },
    litellm: { baseURL: undefined, apiKey: undefined, tool: undefined },
    serper: { apiKey: undefined },
    tavily: { apiKey: undefined },
  },
  prompts: { ...DEFAULT_PROMPTS },
  tools: {
    todo: { enabled: true },
    fetch: { enabled: true },
    filesystem: { enabled: true },
    shell: { enabled: true },
    sleep: { enabled: true },
    browser: { enabled: false },
    subagents: { enabled: true },
  },
  compaction: {
    ratio: 0.75,
    keep: 5,
  },
  reasoning: DEFAULT_REASONING,
  daemon: {
    sessions: { ...DEFAULT_DAEMON.sessions },
    mcproxy: { port: undefined },
  },
  discovery: {
    skillPaths: [...DEFAULT_DISCOVERY.skillPaths],
    instructionCompat: DEFAULT_DISCOVERY.instructionCompat,
  },
  routing: {
    fast: undefined,
    balanced: undefined,
    deep: undefined,
    local: undefined,
    extraction: undefined,
  },
});

function clone<T>(value: T): T {
  return structuredClone(value);
}

function mergeNamedEntries<T extends { name: string }>(
  base: readonly T[],
  overlay: readonly T[],
): T[] {
  const merged = new Map<string, T>(base.map((entry) => [entry.name, entry]));
  for (const entry of overlay) {
    merged.set(entry.name, entry);
  }
  return [...merged.values()];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, overlay: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(overlay)) {
    return overlay as T;
  }
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (value === undefined) {
      continue;
    }
    const current = result[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      result[key] = deepMerge(current, value);
      continue;
    }
    result[key] = value;
  }
  return result as T;
}

function applyOverlay(base: ConfigData, overlay: ConfigOverlay): ConfigData {
  const { providers, llms, ...remaining } = overlay;
  const mergedBase = deepMerge(base, remaining);
  return {
    ...mergedBase,
    providers: providers
      ? mergeNamedEntries(mergedBase.providers, providers)
      : mergedBase.providers,
    llms: llms ? mergeNamedEntries(mergedBase.llms, llms) : mergedBase.llms,
  };
}

function formatLoadError(path: string, error: unknown): Error {
  const message =
    error instanceof Error ? error.message : "Unknown configuration error.";
  return new Error(`Failed to load config from "${path}": ${message}`, {
    cause: error instanceof Error ? error : undefined,
  });
}

function formatValidationError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return "Invalid config.";
  }
  const path = issue.path.map(String).join(".");
  return path
    ? `Invalid config: ${path}: ${issue.message}`
    : `Invalid config: ${issue.message}`;
}

export { LlmProvider };
export type { NamedLlmConfig, NamedProviderConfig };

export class Config {
  private data!: ConfigData;
  protected readonly path: string;
  private readonly overlayPaths: string[];

  public constructor(path: string, options?: ConfigOptions) {
    this.path = path;
    this.overlayPaths = [...(options?.overlayPaths ?? [])];
    this.reload();
  }

  get name(): string {
    return this.data.name;
  }

  private resolveNamedLlm(entry: NamedLlmConfig): ResolvedNamedLlmConfig {
    const matched = this.data.providers.find(
      (provider) => provider.name === entry.provider,
    );
    if (!matched) {
      throw new Error(
        `LLM "${entry.name}" references unknown provider "${entry.provider}".`,
      );
    }
    return {
      name: entry.name,
      provider: matched.provider,
      providerOptions: clone(matched.options),
      llmOptions: clone(entry.options),
      metadata: entry.metadata != null ? clone(entry.metadata) : entry.metadata,
      default: entry.default,
    };
  }

  get providers(): NamedProviderConfig[] {
    return clone(this.data.providers);
  }

  get llm(): LlmConfig {
    const found =
      this.data.llms.find((entry) => entry.default) ?? this.data.llms[0]!;
    const resolved = this.resolveNamedLlm(found);
    return {
      provider: resolved.provider,
      providerOptions: resolved.providerOptions,
      llmOptions: resolved.llmOptions,
      metadata: resolved.metadata,
    };
  }

  get llms(): NamedLlmConfig[] {
    return clone(this.data.llms);
  }

  get resolvedLlms(): ResolvedNamedLlmConfig[] {
    return this.data.llms.map((entry) => this.resolveNamedLlm(entry));
  }

  public resolveLlm(name: string): ResolvedNamedLlmConfig | undefined {
    const found = this.data.llms.find((entry) => entry.name === name);
    return found ? this.resolveNamedLlm(found) : undefined;
  }

  get search(): SearchConfig {
    return clone(this.data.search);
  }

  get prompts(): PromptsConfig {
    return clone(this.data.prompts);
  }

  get tools(): ToolsConfig {
    return clone(this.data.tools);
  }

  get compaction(): CompactionConfig {
    return clone(this.data.compaction);
  }

  get reasoning(): ReasoningDisplay {
    return this.data.reasoning;
  }

  get daemon(): DaemonConfig {
    return clone(this.data.daemon);
  }

  get discovery(): DiscoveryConfig {
    return clone(this.data.discovery);
  }

  get routing(): RoutingConfig {
    return clone(this.data.routing);
  }

  /**
   * Resolves a semantic model tier (`fast`, `balanced`, `deep`, `local`,
   * `extraction`) to a configured LLM name if mapped and valid; otherwise
   * returns `undefined` so callers fall back to the active session model.
   */
  public resolveModelTier(tier: ModelTier): string | undefined {
    const mapped = this.data.routing[tier];
    if (!mapped) {
      return undefined;
    }
    return this.data.llms.some((entry) => entry.name === mapped)
      ? mapped
      : undefined;
  }

  private readJson(path: string, fallback: unknown): unknown {
    if (!existsSync(path)) {
      return fallback;
    }
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      throw formatLoadError(path, error);
    }
  }

  private readOverlay(path: string): ConfigOverlay {
    try {
      return ConfigOverlaySchema.parse(this.readJson(path, {}));
    } catch (error) {
      throw formatLoadError(path, error);
    }
  }

  public reload(): void {
    const wasMissing = !existsSync(this.path);
    let resolved: ConfigData;
    try {
      resolved = ConfigSchema.parse(
        this.readJson(this.path, defaultConfigData()),
      );
    } catch (error) {
      throw formatLoadError(this.path, error);
    }
    for (const overlayPath of this.overlayPaths) {
      resolved = applyOverlay(resolved, this.readOverlay(overlayPath));
    }
    try {
      this.data = ConfigSchema.parse(resolved);
    } catch (error) {
      const origins = [this.path, ...this.overlayPaths].join(", ");
      throw new Error(
        `Failed to validate merged config (sources: ${origins}): ${
          error instanceof Error
            ? error.message
            : "Unknown configuration error."
        }`,
        {
          cause: error instanceof Error ? error : undefined,
        },
      );
    }
    if (wasMissing) {
      this.persist();
    }
  }

  public persist(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2), "utf8");
  }

  public tryUpdate(partial: Partial<ConfigData>): ConfigUpdateResult {
    const parsed = ConfigSchema.safeParse({ ...this.data, ...partial });
    if (!parsed.success) {
      return { ok: false, error: formatValidationError(parsed.error) };
    }
    this.data = parsed.data;
    this.persist();
    return { ok: true };
  }

  public update(partial: Partial<ConfigData>): void {
    const result = this.tryUpdate(partial);
    if (!result.ok) {
      throw new Error(result.error);
    }
  }

  /**
   * Durably write a change to the shared on-disk config file.
   *
   * `build` receives the config whose data the change should be derived from
   * and returns the partial to persist (or `null` to skip). For a plain
   * `Config` this applies against itself and persists normally. `SessionConfig`
   * overrides this to write through to the shared base file (freshly loaded,
   * without project overlays) so ephemeral session overrides — and any
   * overlay-provided values — never leak into it.
   */
  public persistToDisk(
    build: (config: Config) => Partial<ConfigData> | null,
  ): ConfigUpdateResult {
    const partial = build(this);
    if (!partial) {
      return { ok: true };
    }
    return this.tryUpdate(partial);
  }
}
