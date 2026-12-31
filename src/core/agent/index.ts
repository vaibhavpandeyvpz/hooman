import { HoomanToolApprovalIntervention } from "../approvals/intervention.js";
import { usesSharedTitleModel } from "../sessions/generate-title.js";
import { createTitleModel } from "../sessions/title-model.js";
import { resolveCredentials } from "../secrets/config.js";
import { observationPlugin } from "./observations.js";
import { registerPromptSuggestions } from "../suggestions/prompt.js";
import { ChatTurnSteeringIntervention } from "./turn-steering.js";
import { registerSideChat } from "../side/chat.js";
import { isGoalRetry, registerGoalJudge } from "./goal.js";
import {
  Agent,
  BeforeInvocationEvent,
  HookOrder,
  IntervalTrigger,
  SessionManager,
  type LocalAgent,
  type Plugin,
  type InterventionHandler,
} from "@strands-agents/sdk";
import { ContextManager } from "@strands-agents/sdk/context-manager";
import { LocalFileStorage } from "@strands-agents/sdk/storage";
import type { Tool } from "@strands-agents/sdk";
import type { Skill } from "@strands-agents/sdk/vended-plugins/skills";
import { type CompactionConfig, type Config } from "../config.js";
import {
  createFilesystemTools,
  clearReadTimeAgentInstructionState,
} from "../filesystem/tools.js";
import type { LlmOptions } from "../models/types.js";
import { FileMemoryStore } from "../memory/index.js";
import { ToolBasedModelExtractor } from "../memory/model-extractor.js";
import {
  modelProviders,
  type ModelProvider,
  type ModelSession,
} from "../models/index.js";
import { HoomanDefaultModelRetryStrategy } from "./default-retry-strategy.js";
import { loadCommandHooks } from "./hook-config.js";
import type { AgentPlugin } from "../plugins/index.js";
import { CommandHooks } from "./command-hooks.js";
import { getCwd } from "../utils/cwd-context.js";
import type { Manager as McpManager } from "../mcp/index.js";
import type { System as SystemPrompt } from "../prompts/index.js";
import { FlatFileStorage } from "../sessions/flat-file-storage.js";
import { LazySessionManager } from "../sessions/lazy-session-manager.js";
import { createSessionSearchTool } from "../tools/search-sessions.js";
import {
  LAUNCH_SUBAGENT_TOOL_NAME,
  createSubagentTools,
  createSubagentRegistry,
  type SubagentSource,
} from "../subagents/index.js";
import {
  createAskUserTools,
  createDesignPreviewTools,
  createExportTools,
  createTodoTools,
  createFetchTools,
  createGrepTools,
  createSwitchModeTool,
  createSleepTools,
  createThinkingTools,
  createTimeTools,
  createWebSearchTools,
  createMcpDiscoveryTools,
  createCredentialSearchTool,
  createFillCredentialTool,
} from "../tools/index.js";
import { createComputerTool } from "../tools/computer.js";
import { createBrowserTool } from "../tools/browser.js";
import { createShellTools } from "../shell/index.js";
import { createSessionModePromptPlugin } from "./session-mode-plugin.js";
import { createTurnTimePlugin } from "./turn-time-plugin.js";
import {
  clearAgentSkillsPromptInjectionState,
  createAgentSkillsPlugin,
  registerAgentSkillsPlugin,
} from "../skills/index.js";
import { createPromptCachePlugin } from "./prompt-cache-plugin.js";
import { createToolHistoryRecoveryPlugin } from "./tool-history-recovery.js";
import { GitignoreGuardIntervention } from "./gitignore-guard-intervention.js";
import {
  createSessionTitlePlugin,
  type SessionTitleCallback,
} from "./session-title-plugin.js";
import { createContextStrategies } from "./context-strategies.js";
import { McpToolCatalog } from "./mcp-tool-catalog.js";
import {
  createToolVisibilityPlugin,
  ToolVisibilityIntervention,
} from "./tool-visibility-plugin.js";
import { clearTodoState } from "../state/todos.js";
import { MODE_STATE_KEY, type SessionMode } from "../state/session-mode.js";
import { YOLO_STATE_KEY } from "../state/yolo.js";
import { setLlmModality } from "../state/llm-modality.js";
import {
  configuredLlmContext,
  resolveEffectiveLlmOptions,
  resolveLlmMetadata,
  type ResolvedLlmMetadata,
} from "../utils/metadata.js";
import type { ResolvedLlmInputModality } from "../utils/model-metadata.js";
import {
  memoryPath,
  offloadedContentPath,
  sessionsPath,
} from "../utils/paths.js";

const SECTION_BREAK = "\n\n---\n\n";
const MEMORY_STORE_NAME = "long_term";
const MEMORY_EXTRACTION_TURNS = 5;
const MEMORY_MAX_SEARCH_RESULTS = 5;
const agentSessionManagers = new WeakMap<Agent, SessionManager>();

type ToolRegistryContext = {
  config: Config;
  pluginSubagents?: readonly SubagentSource[];
  approval?: HoomanToolApprovalIntervention;
  fixedMode: boolean;
  systemPrompt: string;
  createModel: (name?: string) => ReturnType<ModelProvider["create"]>;
  resolveModality: (
    name?: string,
  ) => Promise<ResolvedLlmInputModality | null | undefined>;
  resolveMetadata: (name?: string) => Promise<ResolvedLlmMetadata | null>;
  manager: McpManager;
};

function createTools({
  config,
  pluginSubagents,
  approval,
  fixedMode,
  systemPrompt,
  createModel,
  resolveModality,
  resolveMetadata,
  manager,
}: ToolRegistryContext): {
  tools: Tool[];
  catalog: McpToolCatalog;
} {
  const tools: Tool[] = [
    ...createTimeTools(),
    ...(config.tools.sleep.enabled ? createSleepTools() : []),
    ...(config.tools.todo.enabled ? createTodoTools() : []),
    ...(config.tools.fetch.enabled ? createFetchTools() : []),
    ...(config.tools.filesystem.enabled ? createFilesystemTools() : []),
    ...(config.tools.filesystem.enabled ? createGrepTools() : []),
    ...(config.tools.shell.enabled
      ? [
          ...createShellTools(),
          createBrowserTool(),
          createComputerTool(),
          createFillCredentialTool(),
        ]
      : []),
    ...(config.search.enabled ? createWebSearchTools(config) : []),
    createCredentialSearchTool(),
    ...createAskUserTools(),
    ...createDesignPreviewTools(),
    ...createExportTools(),
    ...createThinkingTools(),
    ...(fixedMode ? [] : [createSwitchModeTool()]),
  ];

  const catalog = new McpToolCatalog();
  tools.push(...createMcpDiscoveryTools(catalog, manager));

  // MCP servers connect in the background; their tools join the catalog as
  // each server finishes, so startup never waits on them.
  const syncMcpCatalog = () => {
    catalog.replace(
      manager
        .discoveredTools()
        .map((tool) =>
          McpToolCatalog.buildEntry(tool, tool.server, tool.mcpReadOnlyHint),
        ),
    );
  };
  manager.onDiscoveryChange(syncMcpCatalog);
  syncMcpCatalog();

  if (config.tools.subagents.enabled) {
    const subagentRegistry = createSubagentRegistry(config, {
      pluginSubagents,
      knownTools: tools.map((entry) => entry.name),
      systemPrompt,
    });
    const subagentTools = createSubagentTools({
      parent: config.name,
      compaction: config.compaction,
      registry: subagentRegistry,
      approval,
      tools,
      modelNames: config.llms.map((entry) => entry.name),
      createModel,
      resolveModality,
      resolveMetadata,
    });
    tools.push(...subagentTools);
  }

  return { tools, catalog };
}

export function getAgentSessionManager(
  agent: Agent,
): SessionManager | undefined {
  return agentSessionManagers.get(agent);
}

export async function create(
  config: Config,
  system: SystemPrompt,
  mcp: { manager: McpManager },
  print: boolean = false,
  meta: {
    instructions?: string;
    skills?: readonly Skill[];
    userId?: string;
    sessionId?: string;
    /** Auto-approve tools (CLI `--yolo`, ACP toggle); stored on {@link Agent.appState}. */
    yolo?: boolean;
    mode?: SessionMode;
    fixedMode?: boolean;
    interventions?: InterventionHandler[];
    plugins?: AgentPlugin[];
    workspaceRoots?: readonly string[];
    /** Notified when the session-title plugin generates a title (e.g. ACP `session_info_update`). */
    onSessionTitle?: SessionTitleCallback;
  },
): Promise<Agent> {
  // Kick off MCP connections first so they overlap with model setup below.
  mcp.manager.startDiscovery();
  const sessionId = meta.sessionId;
  const userId = meta.userId ?? sessionId;
  // Cache every configured provider so the model can be resolved from the
  // *current* config on demand — keeps model switches (chat `/model`, ACP
  // `session/set_config_option`) applied to subagents, not just the main agent.
  const providerCache = new Map<string, ModelProvider>();
  for (const provider of new Set(
    config.resolvedLlms.map((entry) => entry.provider),
  )) {
    providerCache.set(provider, await modelProviders[provider]!());
  }
  const effectiveOptions = new Map<string, LlmOptions>();
  async function refreshEffectiveOptions(): Promise<void> {
    const resolved = await Promise.all(
      config.resolvedLlms.map(
        async (entry) =>
          [entry.name, await resolveEffectiveLlmOptions(entry)] as const,
      ),
    );
    effectiveOptions.clear();
    for (const [name, options] of resolved) {
      effectiveOptions.set(name, options);
    }
  }
  await refreshEffectiveOptions();

  function resolveLiveLlm(name?: string) {
    if (!name) {
      return config.llm;
    }
    const resolved = config.resolveLlm(name);
    if (!resolved) {
      const available = config.llms.map((entry) => entry.name).join(", ");
      throw new Error(
        `Unknown model "${name}". Configured models: ${available || "(none)"}.`,
      );
    }
    return resolved;
  }

  async function createLiveModel(name?: string, session?: ModelSession) {
    const current = resolveLiveLlm(name);
    const provider = providerCache.get(current.provider);
    if (!provider) {
      throw new Error(`No model provider loaded for "${current.provider}".`);
    }
    const effectiveName =
      name ?? config.resolvedLlms.find((entry) => entry.default)?.name;
    return provider.create(
      await resolveCredentials(current.providerOptions),
      (effectiveName ? effectiveOptions.get(effectiveName) : undefined) ??
        current.llmOptions,
      config.sessionEffort,
      session,
    );
  }

  async function resolveLiveMetadata(name?: string) {
    const live = resolveLiveLlm(name);
    return resolveLlmMetadata(
      live.metadata,
      live.llmOptions.model,
      live.provider,
      configuredLlmContext(live),
    ).catch(() => null);
  }

  async function resolveLiveModality(name?: string) {
    const metadata = await resolveLiveMetadata(name);
    return metadata?.modality;
  }
  const sessionsRoot = sessionsPath();
  // The SDK captures the initial model for memory extraction. Resolve the
  // current one at extraction time so a switch can't reopen a retired context.
  const ctx = createContext(
    sessionId,
    config.compaction,
    sessionsRoot,
    () => agent.model,
  );
  const {
    plugins: contextPlugins = [],
    contextManager,
    sessionManager,
    ...agentContext
  } = ctx;
  const skillsPlugin = createAgentSkillsPlugin(
    meta.plugins?.flatMap((plugin) => plugin.skills),
    meta.skills,
  );
  const fixedMode = meta.fixedMode ?? false;
  // Insert prompt-cache breakpoints for providers that require them (Anthropic,
  // Bedrock). `config.llm` is read per call so runtime model switches apply.
  const promptCachePlugin = createPromptCachePlugin({
    getProvider: () => config.llm.provider,
  });
  // AI session titles from the first user prompt (staged on appState so the
  // session manager's snapshot save persists them).
  const createShortModel = () => {
    const current = config.llm;
    return createTitleModel(current, providerCache.get(current.provider)!);
  };
  const sessionTitlePlugin = createSessionTitlePlugin({
    onTitle: meta.onSessionTitle,
    createTitleModel: createShortModel,
  });

  async function buildBaseSystemPrompt(): Promise<string> {
    await system.reload();
    // Snapshot of servers connected so far; never blocks on pending ones.
    const appendNext = mcp.manager.discoveredInstructions();
    return [system.content, ...appendNext, meta.instructions]
      .filter(Boolean)
      .join(SECTION_BREAK);
  }

  const systemPrompt = await buildBaseSystemPrompt();
  const model = await createLiveModel(
    undefined,
    sessionId ? { sessionId, sessionsRoot } : undefined,
  );

  const cwd = getCwd();
  const lazySessionManager = contextPlugins.find(
    (plugin) => plugin instanceof LazySessionManager,
  );
  const { tools, catalog } = createTools({
    config,
    approval: meta.interventions?.find(
      (handler): handler is HoomanToolApprovalIntervention =>
        handler instanceof HoomanToolApprovalIntervention,
    ),
    pluginSubagents: meta.plugins?.flatMap((plugin) => plugin.subagents),
    fixedMode,
    systemPrompt,
    createModel: (name) => createLiveModel(name),
    resolveModality: (name) => resolveLiveModality(name),
    resolveMetadata: (name) => resolveLiveMetadata(name),
    manager: mcp.manager,
  });

  tools.push(
    createSessionSearchTool(sessionsRoot, (agent) => ({
      sessionId: currentSessionId(agent),
      userId: sessionManager ? userId : agent.appState.get("userId"),
    })),
  );

  function currentSessionId(agent: LocalAgent) {
    return sessionManager?.sessionId ?? lazySessionManager?.getSessionId(agent);
  }
  const handlers = [
    ...loadCommandHooks(cwd, undefined, meta.workspaceRoots),
    ...(meta.plugins?.flatMap((plugin) => plugin.handlers) ?? []),
  ];
  const portable = handlers.length
    ? [new CommandHooks(handlers, cwd, currentSessionId, tools)]
    : [];

  function makeAgent(
    model: Agent["model"],
    messages?: Agent["messages"],
  ): Agent {
    // Only the parent owns session persistence, title generation and steering.
    const side = messages !== undefined;
    const instance = new Agent({
      model,
      messages,
      systemPrompt,
      printer: side ? false : print,
      name: config.name,
      appState: {
        ...(userId ? { userId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(meta.yolo ? { [YOLO_STATE_KEY]: true } : {}),
        ...(meta.mode ? { [MODE_STATE_KEY]: meta.mode } : {}),
      },
      plugins: [
        skillsPlugin,
        createSessionModePromptPlugin(fixedMode),
        createTurnTimePlugin(),
        createToolHistoryRecoveryPlugin(),
        ...(side ? [] : [sessionTitlePlugin]),
        createToolVisibilityPlugin(catalog),
        observationPlugin,
        promptCachePlugin,
        ...(side ? [] : contextPlugins),
        ...portable,
      ],
      // Run portable hooks on each proposed call. An allow is consulted only
      // by discretionary approval, after every mandatory guard has run.
      interventions: [
        ...portable,
        new ToolVisibilityIntervention(),
        new GitignoreGuardIntervention(),
        ...(meta.interventions ?? []).flatMap(
          (handler): InterventionHandler[] => {
            if (!side) return [handler];
            if (handler instanceof ChatTurnSteeringIntervention) return [];
            return [
              handler instanceof HoomanToolApprovalIntervention
                ? handler.forSubagent()
                : handler,
            ];
          },
        ),
      ],
      tools,
      // Shell jobs have their own process, output, and readiness lifecycle.
      backgroundTasks: {
        always: tools.filter(({ name }) => name === LAUNCH_SUBAGENT_TOOL_NAME),
        agentic: tools.filter(
          ({ name }) => name === "grep" || name === "web_search",
        ),
        never: ["*"],
      },
      retryStrategy: new HoomanDefaultModelRetryStrategy(),

      ...(side
        ? {
            contextManager: new ContextManager({
              strategies: createContextStrategies(config.compaction),
              archive: {
                storage: new LocalFileStorage(offloadedContentPath()),
              },
            }),
            // Explicit memory tools are shared, private turns aren't auto-extracted.
            memoryManager: createMemoryManager(undefined, false),
          }
        : { contextManager, sessionManager, ...agentContext }),
    });
    registerAgentSkillsPlugin(instance, skillsPlugin);
    instance.addHook(
      BeforeInvocationEvent,
      async (event) => {
        if (!isGoalRetry(event.agent)) clearTodoState(event.agent);
        clearReadTimeAgentInstructionState(event.agent);
        clearAgentSkillsPromptInjectionState(event.agent);
        event.agent.systemPrompt = await buildBaseSystemPrompt();
        await refreshEffectiveOptions();
        const metadata = await resolveLiveMetadata();
        setLlmModality(event.agent, metadata?.modality);
        applyContextWindow(instance, metadata);
      },
      { order: HookOrder.SDK_FIRST - 1 },
    );
    return instance;
  }

  const agent = makeAgent(model);
  if (sessionManager) {
    agentSessionManagers.set(agent, sessionManager);
  }
  registerPromptSuggestions(agent, {
    simple: createShortModel,
    // Reuse the active provider connection. Native adapters own mutable KV
    // sequences, so use a private context with the same shared weights there.
    full: () =>
      usesSharedTitleModel(agent.model)
        ? createLiveModel()
        : Promise.resolve(agent.model),
    metadata: () => resolveLiveMetadata(),
  });
  registerGoalJudge(agent, () =>
    createLiveModel(config.llms.find((entry) => entry.goal)?.name),
  );
  await agent.initialize();
  registerSideChat(agent, {
    metadata: () => resolveLiveMetadata(),
    model: () => createLiveModel(),
    createAgent: makeAgent,
  });
  // Seed modality so binary read_file can emit ImageBlocks when the model
  // supports images (refreshed again on model switch / BeforeInvocation).
  const initialMetadata = await resolveLlmMetadata(
    config.llm.metadata,
    config.llm.llmOptions.model,
    config.llm.provider,
    configuredLlmContext(config.llm),
  ).catch(() => null);
  setLlmModality(agent, initialMetadata?.modality);
  applyContextWindow(agent, initialMetadata);

  return agent;
}

/**
 * Tells the model its context window from Hooman's LLM metadata so context
 * utilization (and the `compaction.ratio` trigger) is measured against the
 * real window instead of the SDK's default for models it does not know.
 */
function applyContextWindow(
  agent: Agent,
  metadata: ResolvedLlmMetadata | null,
): void {
  if (metadata?.context) {
    agent.model.updateConfig({ contextWindowLimit: metadata.context });
  }
}

export function createContext(
  sessionId: string | undefined,
  compaction: CompactionConfig,
  sessionsRoot = sessionsPath(),
  getModel?: () => Agent["model"],
): {
  plugins: Plugin[];
  contextManager: ContextManager;
  memoryManager: ReturnType<typeof createMemoryManager>;
  sessionManager?: SessionManager;
} {
  // Archive on disk so truncated/summarized content stays retrievable via
  // `retrieve_context` across restarts of a resumed session.
  const archiveRoot = offloadedContentPath();
  const storage = new FlatFileStorage(sessionsRoot, archiveRoot);
  const lazy = sessionId ? undefined : new LazySessionManager({ storage });
  const archive = new LocalFileStorage(archiveRoot);
  const contextManager = new ContextManager({
    strategies: createContextStrategies(compaction),
    archive: { storage: lazy ? lazy.archiveStorage(archive) : archive },
  });
  const memoryManager = createMemoryManager(getModel);

  if (lazy) {
    return {
      plugins: [lazy],
      contextManager,
      memoryManager,
    };
  }

  const sessionManager = new SessionManager({
    sessionId,
    storage: { snapshot: storage },
    saveLatestOn: "message",
  });

  return {
    plugins: [],
    sessionManager,
    contextManager,
    memoryManager,
  };
}

function createMemoryManager(getModel?: () => Agent["model"], extract = true) {
  const store = new FileMemoryStore({
    baseDir: memoryPath(),
    name: MEMORY_STORE_NAME,
    description:
      "Durable facts, preferences, recurring tasks, and stable context learned about the current user across sessions.",
    maxSearchResults: MEMORY_MAX_SEARCH_RESULTS,
    writable: true,
    extraction: extract
      ? {
          trigger: new IntervalTrigger({ turns: MEMORY_EXTRACTION_TURNS }),
          extractor: new ToolBasedModelExtractor({ getModel }),
        }
      : undefined,
  });

  return {
    stores: [store],
    // add_memory: opt in, and return as soon as writes dispatch instead of awaiting them
    addToolConfig: { waitForWrites: false },
  };
}
