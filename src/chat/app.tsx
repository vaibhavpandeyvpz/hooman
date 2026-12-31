import { setProjectTrust } from "../core/utils/project-registry.js";
import { sessionsPath } from "../core/utils/paths.js";
import type { ReasoningEffort } from "../core/models/types.js";
import { commandText, initPrompt } from "../core/prompts/commands.js";
import {
  attachmentLabel,
  mediaName,
  transcriptMessages,
} from "../core/sessions/transcript.js";
import { SubagentTranscript } from "./components/SubagentTranscript.js";
import { DetailPanel, type DetailPage } from "./components/DetailPanel.js";
import { displayToolValue } from "./components/ToolEvent.js";
import { resolveCredentials } from "../core/secrets/config.js";
import { theme } from "../core/theme.js";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import fastq from "fastq";
import { VoiceController } from "../core/voice/controller.js";
import { Box, Text, Static, useApp, useInput, useWindowSize } from "ink";
import {
  Message,
  TextBlock,
  ToolResultBlock,
  ToolUseBlock,
  type Agent,
  type AgentStreamEvent,
  type ContentBlock,
  type Usage,
} from "@strands-agents/sdk";
import { createEmptyUsage } from "../core/utils/strands-usage-accumulate.js";
import type { Config } from "../core/config.js";
import type { Manager as McpManager } from "../core/mcp/index.js";
import {
  modelProviders,
  modelContextWindow,
  releaseModelContext,
} from "../core/models/index.js";
import {
  subscribeModelDownloadProgress,
  type ModelDownloadProgress,
} from "../core/utils/download-progress.js";
import {
  subscribeModelRetryProgress,
  type ModelRetryProgress,
} from "../core/agent/retry-progress.js";
import { toAdditiveUsage } from "../core/utils/usage.js";
import {
  listSubagents,
  stopSubagent,
  subscribeSubagents,
  subscribeSubagentUsage,
} from "../core/subagents/index.js";
import {
  computeUsageCostUsd,
  configuredLlmContext,
  contextTokensFromUsage,
  resolveEffectiveLlmOptions,
  resolveLlmMetadata,
  type ResolvedLlmMetadata,
} from "../core/utils/metadata.js";
import {
  nextReasoningEffort,
  parseReasoningEffortArg,
  REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_OFF,
} from "../core/utils/reasoning-effort.js";
import {
  formatModeNames,
  isKnownSessionMode,
  type KnownSessionMode,
} from "../core/modes/index.js";
import type { Registry } from "../core/skills/index.js";
import { takeFileToolDisplay } from "../core/state/file-tool-display.js";
import { ChatApprovalController } from "./approvals.js";
import { ChatQuestionController, type ChatQuestion } from "./questions.js";
import { ChatTurnSteeringController } from "./steering.js";
import { BottomChrome } from "./components/BottomChrome.js";
import { SideChat } from "./components/SideChat.js";
import { handoffText, sideQuestion } from "../core/side/types.js";
import {
  LiveTranscript,
  TranscriptLine,
  scrollbackCount,
} from "./components/Transcript.js";
import { EmptyChatBanner } from "./components/EmptyChatBanner.js";
import type { ApprovalRequest, ChatLine } from "./types.js";
import { getTodoViewState, type TodoViewState } from "../core/state/todos.js";
import {
  getShellJobViewState,
  type ShellJobViewState,
} from "../core/state/shell-jobs.js";
import { getShellJobManager, type ShellJobInfo } from "../core/shell/index.js";
import { getModeState, type SessionMode } from "../core/state/session-mode.js";
import {
  appendSyntheticModeTransition,
  transitionSessionMode,
} from "../core/tools/switch-mode.js";
import { isYoloEnabled, setYoloEnabled } from "../core/state/yolo.js";
import { getAgentSessionManager } from "../core/agent/index.js";
import { compactConversation } from "../core/agent/context-strategies.js";
import { chatVoiceContent, useChatVoice } from "./voice.js";
import { attachmentPathsToPromptBlocks } from "../core/utils/attachments.js";
import { isMouseInput } from "./mouse.js";
import type { PromptSubmission } from "./components/prompt-input/hooks/usePromptInputController.js";
import { suggestionDelayMs } from "../core/suggestions/settings.js";
import { suggestionsFor } from "../core/suggestions/prompt.js";
import { runAgentTurn } from "../core/agent/goal.js";
import {
  type GoalStatus,
  GOAL_COMMAND,
  GOAL_USAGE,
  parseGoal,
  goalPrompt,
} from "../core/prompts/goal.js";
import {
  listSkillCommands,
  skillCommandPrompt,
  type SkillCommand,
} from "../core/skills/index.js";
import type { ChatPicker } from "./components/ChromePicker.js";
import { listCliSessions } from "../core/sessions/list-cli-sessions.js";

/** Status bar: Strands `Usage` for the current user turn + summed latency across model cycles. */
type TurnUsageStatus = Usage & {
  latencyMs: number;
  tokensPerSecond?: number;
};

function emptyTurnUsage(): TurnUsageStatus {
  return { ...createEmptyUsage(), latencyMs: 0 };
}

/**
 * Session metadata meter: cumulative USD cost (accrued per request at the
 * rates of the model that served it) and the latest request's context tokens.
 * `unpriced` flips once a request with usage ran without resolved pricing —
 * the total would be incomplete, so cost display stops for the session.
 */
type BillingMeter = {
  costUsd: number;
  unpriced: boolean;
  contextUsed?: number;
};

type ChatAppProps = {
  agent: Agent;
  config: Config;
  sessionId: string;
  manager: McpManager;
  registry: Registry;
  approvals: ChatApprovalController;
  questions: ChatQuestionController;
  steering: ChatTurnSteeringController;
  prompt?: string;
  onExit: () => void;
  onNewSession: () => void;
  onResumeSession: (sessionId: string) => void;
  onConfigure: () => void;
};

type QueuedPrompt = {
  id: string;
  prompt: PromptSubmission;
};

function normalizePromptSubmission(
  value: string | PromptSubmission,
): PromptSubmission {
  if (typeof value === "string") {
    return { text: value, attachments: [] };
  }
  return {
    text: value.text,
    attachments: [
      ...new Set(value.attachments.map((item) => item.trim()).filter(Boolean)),
    ],
  };
}

function nowId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function shortSessionId(sessionId: string): string {
  const parts = sessionId.split("-");
  return parts.length > 1 ? (parts[parts.length - 1] ?? sessionId) : sessionId;
}

function formatSessionAge(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const deltaMs = Date.now() - date.getTime();
  if (!Number.isFinite(deltaMs)) {
    return "unknown";
  }
  if (deltaMs < 60_000) {
    return "just now";
  }
  const minutes = Math.floor(deltaMs / 60_000);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    return `${days}d ago`;
  }
  return date.toISOString().slice(0, 10);
}

function stringifyUnknown(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function blockToFallbackText(block: ContentBlock): string | null {
  if (block.type === "textBlock" || block.type === "reasoningBlock")
    return block.text ?? null;
  return null;
}

function toToolResultText(result: unknown): string {
  const data = result as {
    status?: string;
    content?: Array<{ type?: string; text?: string; json?: unknown }>;
  };
  const pieces = (data.content ?? []).map((item) => {
    if (item.type === "textBlock" && typeof item.text === "string") {
      return item.text;
    }
    if (item.type === "jsonBlock") {
      return stringifyUnknown(item.json);
    }
    const media = item.type && mediaName({ ...item, type: item.type });
    return media ? attachmentLabel(media) : stringifyUnknown(item);
  });
  const body = pieces.filter(Boolean).join("\n");
  return body || `Tool finished with status: ${data.status ?? "unknown"}`;
}

function getToolUseId(value: unknown): string | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const data = value as {
    toolUseId?: unknown;
    toolUse?: { toolUseId?: unknown };
  };
  if (typeof data.toolUseId === "string") {
    return data.toolUseId;
  }
  if (typeof data.toolUse?.toolUseId === "string") {
    return data.toolUse.toolUseId;
  }
  return null;
}

function estimateReasoningTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return Math.max(1, Math.round(trimmed.length / 4));
}

function buildInitialTranscript(messages: Message[]): ChatLine[] {
  const lines: ChatLine[] = [];
  const toolResults = new Map<string, ToolResultBlock>();

  for (const message of messages) {
    for (const block of message.content) {
      if (block instanceof ToolResultBlock) {
        toolResults.set(block.toolUseId, block);
      }
    }
  }

  for (const message of transcriptMessages(messages, "labels")) {
    if (message.role === "user") {
      const parts = message.content
        .filter((block) => !(block instanceof ToolResultBlock))
        .map((block) => blockToFallbackText(block)?.trimEnd() ?? "")
        .filter(Boolean);
      if (parts.length > 0) {
        lines.push({
          id: nowId(),
          role: "user",
          content: parts.join("\n\n"),
          done: true,
        });
      }
      continue;
    }

    if (message.role !== "assistant") {
      continue;
    }

    for (const block of message.content) {
      if (block instanceof ToolUseBlock) {
        const result = toolResults.get(block.toolUseId);
        lines.push({
          id: nowId(),
          role: "tool",
          title: "tool",
          toolName: block.name,
          content: stringifyUnknown(block.input ?? {}),
          resultContent: result ? toToolResultText(result) : undefined,
          failed: result?.status === "error",
          phase: result ? "done" : "running",
          done: Boolean(result),
        });
        continue;
      }

      if (block.type === "reasoningBlock") {
        const text = blockToFallbackText(block)?.trim();
        if (text) {
          lines.push({
            id: nowId(),
            role: "thought",
            content: text,
            done: true,
            estimatedTokens: estimateReasoningTokens(text),
          });
        }
        continue;
      }

      const text = blockToFallbackText(block)?.trimEnd();
      if (text) {
        lines.push({
          id: nowId(),
          role: "assistant",
          content: text,
          done: true,
        });
      }
    }
  }

  return lines;
}

function currentModelName(config: Config): string {
  return (
    config.llms.find((m) => m.default)?.name ??
    config.llms[0]?.name ??
    "unknown"
  );
}

function currentModelLabel(config: Config): string {
  const active = config.llms.find((m) => m.default) ?? config.llms[0];
  if (!active) {
    return "unknown";
  }
  // return `${active.name} (${active.options.provider}/${active.options.model})`;
  return active.name;
}

function parseChatCommand(text: string): { name: string; args: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return null;
  }
  const withoutSlash = trimmed.slice(1).trim();
  if (!withoutSlash) {
    return null;
  }
  const firstSpace = withoutSlash.indexOf(" ");
  if (firstSpace === -1) {
    return { name: withoutSlash.toLowerCase(), args: "" };
  }
  return {
    name: withoutSlash.slice(0, firstSpace).toLowerCase(),
    args: withoutSlash.slice(firstSpace + 1).trim(),
  };
}

function parseYoloToggleArg(raw: string): boolean | undefined {
  const t = raw.trim().toLowerCase();
  if (
    t === "on" ||
    t === "true" ||
    t === "1" ||
    t === "yes" ||
    t === "enable" ||
    t === "enabled"
  ) {
    return true;
  }
  if (
    t === "off" ||
    t === "false" ||
    t === "0" ||
    t === "no" ||
    t === "disable" ||
    t === "disabled"
  ) {
    return false;
  }
  return undefined;
}

function parseSessionModeArg(raw: string): SessionMode | undefined {
  const t = raw.trim().toLowerCase();
  if (isKnownSessionMode(t)) {
    return t;
  }
  return undefined;
}

function listModelsText(config: Config): string {
  const current = currentModelName(config);
  const options = config.llms.map((entry) => {
    const marker = entry.name === current ? "*" : "-";
    const resolved = config.resolveLlm(entry.name);
    if (!resolved) {
      return `${marker} ${entry.name} (${entry.provider}/${entry.options.model})`;
    }
    return `${marker} ${entry.name} (${entry.provider} -> ${resolved.provider}/${resolved.llmOptions.model})`;
  });
  return [
    `Current model: ${current}`,
    "Available models:",
    ...options,
    'Use "/model <name>" to switch for this chat session.',
  ].join("\n");
}

const SLASH_COMMANDS = [
  {
    name: "side",
    description: "Ask privately alongside this chat · /side [question]",
  },
  GOAL_COMMAND,
  {
    name: "trust",
    description: "Trust project hooks, MCP servers and saved approvals.",
  },
  { name: "tools", description: "Inspect completed tool calls, newest first." },
  {
    name: "status",
    description: "Show or hide token, cost, tool and MCP details.",
  },
  { name: "help", description: "Show keyboard shortcuts and chat commands." },
  {
    name: "agents",
    description: "Inspect subagent activity and stop a running specialist.",
  },
  { name: "plugins", description: "List installed Agent Plugins." },
  { name: "voice", description: "Toggle mic · /voice on, off, or test" },
  {
    name: "compact",
    description: "Compact conversation history now.",
  },
  {
    name: "config",
    description: "Launch the configuration flow.",
  },
  {
    name: "init",
    description: "Generate or refresh AGENTS.md for this project.",
  },
  {
    name: "effort",
    description: "Pick reasoning effort for this session only.",
  },
  {
    name: "mode",
    description: `Session mode: ${formatModeNames()}.`,
  },
  {
    name: "model",
    description: "Pick or set the chat model.",
  },
  {
    name: "new",
    description: "Start a new chat session.",
  },
  {
    name: "sessions",
    description: "Browse and resume saved sessions.",
  },
  {
    name: "tasks",
    description: "List background shell jobs and stop one.",
  },
  {
    name: "yolo",
    description: "Auto-approve tools (on|off).",
  },
] as const;

type SlashCommandItem = { name: string; description: string };

/** Built-in command names; skills can never claim these. */
const RESERVED_COMMAND_NAMES: ReadonlySet<string> = new Set(
  SLASH_COMMANDS.map((item) => item.name),
);

function matchingSlashCommands(
  input: string,
  commands: readonly SlashCommandItem[],
): SlashCommandItem[] {
  const trimmed = input.trimStart();
  if (!trimmed.startsWith("/")) {
    return [];
  }
  const query = trimmed.slice(1).toLowerCase();
  if (!query) {
    return [...commands];
  }
  if (query.includes(" ")) {
    return [];
  }
  return commands.filter((item) => item.name.startsWith(query));
}

export function ChatApp({
  agent,
  config,
  sessionId,
  manager,
  registry,
  approvals,
  questions,
  steering,
  prompt,
  onExit,
  onNewSession,
  onResumeSession,
  onConfigure,
}: ChatAppProps): React.JSX.Element {
  const { exit } = useApp();
  const windowSize = useWindowSize();
  const [panel, setPanel] = useState<DetailPage[] | "agents" | null>(null);
  const [runs, setRuns] = useState(() => listSubagents(agent));
  useEffect(() => {
    const refresh = () => setRuns(listSubagents(agent));
    refresh();
    return subscribeSubagents(agent, refresh);
  }, [agent]);
  const active = runs.filter((r) => !r.finishedAt);
  const [details, setDetails] = useState(false);
  const [input, setInput] = useState("");
  const [suggestionId, setSuggestionId] = useState<string>();
  const [suggestion, setSuggestion] = useState<string>();
  const [side, setSide] = useState<{ question: string }>();
  const [sideOpen, setSideOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<ChatLine[]>(() =>
    buildInitialTranscript(agent.messages),
  );
  const [skillsFound, setSkillsFound] = useState(0);
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  const [turnElapsedMs, setTurnElapsedMs] = useState(0);
  const [usage, setUsage] = useState<TurnUsageStatus>(emptyTurnUsage);
  const [metadata, setMetadata] = useState<ResolvedLlmMetadata | null>(null);
  const [billingMeter, setBillingMeter] = useState<BillingMeter>({
    costUsd: 0,
    unpriced: false,
  });
  const metadataRef = useRef<ResolvedLlmMetadata | null>(null);
  // Resolve model metadata (config `metadata` block merged with the daily
  // models.dev catalog cache) for the active model; re-run on model switches.
  const refreshMetadata = useCallback(() => {
    const resolved = config.llm;
    void resolveLlmMetadata(
      resolved.metadata,
      resolved.llmOptions.model,
      resolved.provider,
      configuredLlmContext(resolved),
    )
      .catch(() => null)
      .then((next) => {
        metadataRef.current = next;
        setMetadata(next);
      });
  }, [config]);
  useEffect(() => {
    refreshMetadata();
  }, [refreshMetadata]);
  useEffect(
    () =>
      subscribeSubagentUsage(agent, (report) => {
        const hasTokens = (report.usage.totalTokens ?? 0) > 0;
        if (!hasTokens) {
          return;
        }
        setBillingMeter((prev) => ({
          costUsd: report.metadata?.costs
            ? prev.costUsd +
              computeUsageCostUsd(report.usage, report.metadata.costs)
            : prev.costUsd,
          unpriced: prev.unpriced || !report.metadata?.costs,
          contextUsed: prev.contextUsed,
        }));
      }),
    [agent],
  );
  const [pendingApproval, setPendingApproval] =
    useState<ApprovalRequest | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<ChatQuestion | null>(
    null,
  );
  const [picker, setPicker] = useState<ChatPicker>(null);
  /** Forces StatusBar to re-read yolo/mode from agent when those change without a picker close or rebuild. */
  const [, setSessionChromeEpoch] = useState(0);
  const bumpSessionChrome = useCallback(() => {
    setSessionChromeEpoch((n) => n + 1);
  }, []);
  const [slashHighlightIndex, setSlashHighlightIndex] = useState(0);
  const [skillCommands, setSkillCommands] = useState<SkillCommand[]>([]);

  useEffect(() => {
    let cancelled = false;
    void listSkillCommands(agent, RESERVED_COMMAND_NAMES)
      .then((commands) => {
        if (!cancelled) {
          setSkillCommands(commands);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [agent]);

  const allSlashCommands = useMemo<SlashCommandItem[]>(
    () => [...SLASH_COMMANDS, ...skillCommands],
    [skillCommands],
  );
  const [activeGoal, setActiveGoal] = useState<GoalStatus | null>(null);
  const [queuedPrompts, setQueuedPrompts] = useState<QueuedPrompt[]>([]);
  const [mcpNeedsAttention, setMcpNeedsAttention] = useState(false);
  const [sessionItems, setSessionItems] = useState<
    Array<{ label: string; value: string }>
  >([]);
  const [todoState, setTodoState] = useState<TodoViewState>(() =>
    getTodoViewState(agent),
  );
  const [shellJobState, setShellJobState] = useState<ShellJobViewState>(() =>
    getShellJobViewState(agent),
  );
  const [pendingStopJob, setPendingStopJob] = useState<ShellJobInfo | null>(
    null,
  );
  // In-flight model weights download (llama.cpp GGUF fetched from the Hugging
  // Face Hub on first use); rendered as a transient progress row in the chrome.
  const [downloadProgress, setDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  useEffect(() => {
    return subscribeModelDownloadProgress((progress) => {
      setDownloadProgress(progress.status === "downloading" ? progress : null);
    });
  }, []);
  const mountedRef = useRef(true);
  const runningRef = useRef(false);
  const retryLineIdRef = useRef<string | null>(null);
  const assistantLineIdRef = useRef<string | null>(null);
  const assistantCommittedTextRef = useRef("");
  const streamedAssistantBlockRef = useRef<string | null>(null);
  const thoughtLineIdRef = useRef<string | null>(null);
  const thoughtTextRef = useRef("");
  const thoughtStartedAtRef = useRef<number | null>(null);
  const toolLineIdsRef = useRef(new Map<string, string>());
  const pendingToolLineIdsRef = useRef<string[]>([]);
  // Timestamp of the first reasoning or text delta since the last model request
  // completed; used to derive output tokens/sec (generation-only, excludes
  // time-to-first-token and inter-request tool time).
  const genStartRef = useRef<number | null>(null);
  const initialRanRef = useRef(false);
  const queuedPromptsRef = useRef<QueuedPrompt[]>([]);
  const skippedQueueIdsRef = useRef(new Set<string>());

  useEffect(() => {
    queuedPromptsRef.current = queuedPrompts;
  }, [queuedPrompts]);

  useEffect(() => {
    let cancelled = false;
    void registry
      .list()
      .then((skills) => {
        if (!cancelled) {
          setSkillsFound(skills.length);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSkillsFound(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [registry]);

  // Surface MCP OAuth state in the status bar. Re-checked whenever a turn ends,
  // since a tool call may have triggered (or completed) an auth flow mid-session.
  useEffect(() => {
    let cancelled = false;
    void manager
      .listAuthStatuses()
      .then((rows) => {
        if (cancelled) {
          return;
        }
        setMcpNeedsAttention(
          rows.some(
            (row) =>
              row.status === "unauthenticated" || row.status === "expired",
          ),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setMcpNeedsAttention(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [manager, running]);

  useEffect(() => {
    if (!running || turnStartedAt === null) {
      setTurnElapsedMs(0);
      return;
    }
    setTurnElapsedMs(Date.now() - turnStartedAt);
    const timer = setInterval(() => {
      setTurnElapsedMs(Date.now() - turnStartedAt);
    }, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, [running, turnStartedAt]);

  useEffect(() => {
    const cleanupListener = approvals.subscribe(() => {
      setPendingApproval(approvals.pending);
    });
    return () => {
      cleanupListener();
    };
  }, [approvals]);

  useEffect(() => {
    const cleanupListener = questions.subscribe(() => {
      setPendingQuestion(questions.pending);
    });
    return () => {
      cleanupListener();
    };
  }, [questions]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) {
        return;
      }
      setTodoState(getTodoViewState(agent));
      setShellJobState(getShellJobViewState(agent));
    };
    refresh();
    const timer = setInterval(refresh, running ? 200 : 800);
    const manager = getShellJobManager(agent);
    const unsub = manager.on(() => {
      if (active) {
        setShellJobState(getShellJobViewState(agent));
      }
    });
    return () => {
      active = false;
      clearInterval(timer);
      unsub();
    };
  }, [agent, running]);

  const totalTools =
    (agent as Agent & { tools?: unknown[] }).tools?.length ?? 0;
  const slashCommands = useMemo(
    () => matchingSlashCommands(input, allSlashCommands),
    [input, allSlashCommands],
  );

  useEffect(() => {
    setSlashHighlightIndex((i) => {
      if (slashCommands.length === 0) {
        return 0;
      }
      return Math.min(Math.max(0, i), slashCommands.length - 1);
    });
  }, [slashCommands]);

  const completeSlashCommand = useCallback(() => {
    const cmd = slashCommands[slashHighlightIndex];
    if (!cmd) {
      return;
    }
    setInput(`/${cmd.name} `);
  }, [slashCommands, slashHighlightIndex]);

  const slashMenu = useMemo(() => {
    if (slashCommands.length === 0) {
      return undefined;
    }
    const hi = Math.min(slashHighlightIndex, slashCommands.length - 1);
    const row = slashCommands[hi];
    return {
      itemCount: slashCommands.length,
      highlightIndex: hi,
      highlightedCommandName: row?.name ?? "",
      onHighlightChange: setSlashHighlightIndex,
      completeSelected: completeSlashCommand,
    };
  }, [slashCommands, slashHighlightIndex, completeSlashCommand]);

  const appendLine = useCallback((line: ChatLine) => {
    setLines((prev) => [...prev, line]);
  }, []);

  const updateLine = useCallback((id: string, patch: Partial<ChatLine>) => {
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    );
  }, []);

  const removeLine = useCallback((id: string) => {
    setLines((prev) => prev.filter((line) => line.id !== id));
  }, []);

  const clearRetryLine = useCallback(() => {
    const id = retryLineIdRef.current;
    if (!id) {
      return;
    }
    removeLine(id);
    retryLineIdRef.current = null;
  }, [removeLine]);

  const upsertRetryLine = useCallback((progress: ModelRetryProgress) => {
    const id = retryLineIdRef.current ?? nowId();
    retryLineIdRef.current = id;
    const line: ChatLine = {
      id,
      role: "retry",
      title: "retry",
      content: progress.error,
      errorDetail: progress.errorDetail,
      retryInSeconds: progress.retryInSeconds,
      attempt: progress.nextAttempt,
      maxAttempts: progress.maxAttempts,
      done: false,
    };
    setLines((prev) => {
      const index = prev.findIndex((entry) => entry.id === id);
      if (progress.status === "retrying") {
        return index === -1 ? prev : prev.filter((entry) => entry.id !== id);
      }
      if (index === -1) {
        return [...prev, line];
      }
      return prev.map((entry) =>
        entry.id === id ? { ...entry, ...line } : entry,
      );
    });
    if (progress.status === "retrying") {
      retryLineIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    return subscribeModelRetryProgress((progress) => {
      if (
        progress.sessionId !== undefined &&
        progress.sessionId !== sessionId
      ) {
        return;
      }
      upsertRetryLine(progress);
    });
  }, [sessionId, upsertRetryLine]);

  const replaceAssistantText = useCallback((text: string) => {
    const id = assistantLineIdRef.current;
    if (!id) {
      return;
    }
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, content: text } : line)),
    );
  }, []);

  const appendAssistantText = useCallback(
    (text: string) => {
      streamedAssistantBlockRef.current = `${
        streamedAssistantBlockRef.current ?? ""
      }${text}`;
      replaceAssistantText(
        `${assistantCommittedTextRef.current}${streamedAssistantBlockRef.current}`,
      );
    },
    [replaceAssistantText],
  );

  const commitAssistantBlock = useCallback(
    (text: string) => {
      assistantCommittedTextRef.current = `${assistantCommittedTextRef.current}${text}`;
      streamedAssistantBlockRef.current = null;
      replaceAssistantText(assistantCommittedTextRef.current);
    },
    [replaceAssistantText],
  );

  const finalizeAssistantLine = useCallback(() => {
    const id = assistantLineIdRef.current;
    if (!id) {
      return;
    }
    const text = `${assistantCommittedTextRef.current}${
      streamedAssistantBlockRef.current ?? ""
    }`;
    if (text.trim().length === 0) {
      removeLine(id);
    } else {
      updateLine(id, { done: true });
    }
    assistantLineIdRef.current = null;
    assistantCommittedTextRef.current = "";
    streamedAssistantBlockRef.current = null;
  }, [removeLine, updateLine]);

  const ensureAssistantLine = useCallback((): string => {
    const existing = assistantLineIdRef.current;
    if (existing) {
      return existing;
    }
    const id = nowId();
    assistantLineIdRef.current = id;
    assistantCommittedTextRef.current = "";
    streamedAssistantBlockRef.current = null;
    appendLine({
      id,
      role: "assistant",
      content: "",
      done: false,
    });
    return id;
  }, [appendLine]);

  const finalizeThoughtLine = useCallback(() => {
    const id = thoughtLineIdRef.current;
    if (!id) {
      return;
    }
    const finishedAt = Date.now();
    updateLine(id, {
      done: true,
      finishedAt,
      estimatedTokens: estimateReasoningTokens(thoughtTextRef.current),
    });
    thoughtLineIdRef.current = null;
    thoughtTextRef.current = "";
    thoughtStartedAtRef.current = null;
  }, [updateLine]);

  const ensureThoughtLine = useCallback((): string => {
    const existing = thoughtLineIdRef.current;
    if (existing) {
      return existing;
    }
    finalizeAssistantLine();
    const startedAt = Date.now();
    const id = nowId();
    thoughtLineIdRef.current = id;
    thoughtTextRef.current = "";
    thoughtStartedAtRef.current = startedAt;
    appendLine({
      id,
      role: "thought",
      content: "",
      done: false,
      startedAt,
    });
    return id;
  }, [appendLine, finalizeAssistantLine]);

  const appendThoughtText = useCallback(
    (text: string) => {
      const id = ensureThoughtLine();
      thoughtTextRef.current = `${thoughtTextRef.current}${text}`;
      setLines((prev) =>
        prev.map((line) =>
          line.id === id
            ? { ...line, content: `${line.content}${text}` }
            : line,
        ),
      );
    },
    [ensureThoughtLine],
  );

  const handleModelCommand = useCallback(
    async (args: string) => {
      if (runningRef.current) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "model",
          content:
            "Wait for the active turn to finish before switching models.",
          done: true,
        });
        return;
      }
      if (!args) {
        setPicker("model");
        return;
      }
      const match = config.llms.find((entry) => entry.name === args);
      if (!match) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "model",
          content: `Unknown model "${args}".\n\n${listModelsText(config)}`,
          done: true,
        });
        return;
      }
      if (match.name === currentModelName(config)) {
        return;
      }
      const previous = currentModelName(config);
      config.update({
        llms: config.llms.map((entry) => ({
          ...entry,
          default: entry.name === match.name,
        })),
      });
      try {
        const resolved = config.llm;
        const provider = await modelProviders[resolved.provider]!();
        const previousModel = agent.model;
        agent.model = await provider.create(
          await resolveCredentials(resolved.providerOptions),
          await resolveEffectiveLlmOptions(resolved),
          config.sessionEffort,
          { sessionId, sessionsRoot: sessionsPath() },
        );
        await releaseModelContext(previousModel);
        // Persist the default-model choice to the shared config so it survives
        // restarts. Only applies when the model exists in the base config
        // (overlay-only models stay session-scoped).
        config.persistToDisk((base) =>
          base.llms.some((entry) => entry.name === match.name)
            ? {
                llms: base.llms.map((entry) => ({
                  ...entry,
                  default: entry.name === match.name,
                })),
              }
            : null,
        );
        refreshMetadata();
      } catch (error) {
        config.update({
          llms: config.llms.map((entry) => ({
            ...entry,
            default: entry.name === previous,
          })),
        });
        appendLine({
          id: nowId(),
          role: "system",
          title: "error",
          content: error instanceof Error ? error.message : String(error),
          done: true,
        });
      }
    },
    [agent, appendLine, config, refreshMetadata, sessionId],
  );

  const applyReasoningEffort = useCallback(
    async (nextEffort: ReasoningEffort | undefined) => {
      const previous = config.sessionEffort;
      config.sessionEffort = nextEffort;
      try {
        const resolved = config.llm;
        const provider = await modelProviders[resolved.provider]!();
        const previousModel = agent.model;
        agent.model = await provider.create(
          await resolveCredentials(resolved.providerOptions),
          await resolveEffectiveLlmOptions(resolved),
          config.sessionEffort,
          { sessionId, sessionsRoot: sessionsPath() },
        );
        await releaseModelContext(previousModel);
        bumpSessionChrome();
      } catch (error) {
        config.sessionEffort = previous;
        bumpSessionChrome();
        appendLine({
          id: nowId(),
          role: "system",
          title: "error",
          content: error instanceof Error ? error.message : String(error),
          done: true,
        });
      }
    },
    [agent, appendLine, bumpSessionChrome, config, sessionId],
  );

  const cycleReasoningEffort = useCallback(
    async (direction: 1 | -1) => {
      if (runningRef.current) {
        return;
      }
      await applyReasoningEffort(
        nextReasoningEffort(config.sessionEffort, direction),
      );
    },
    [applyReasoningEffort, config],
  );

  const handleEffortCommand = useCallback(
    async (args: string) => {
      if (runningRef.current) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "effort",
          content:
            "Wait for the active turn to finish before changing reasoning effort.",
          done: true,
        });
        return;
      }
      const trimmed = args.trim();
      if (!trimmed) {
        setPicker("effort");
        return;
      }
      const parsed = parseReasoningEffortArg(trimmed);
      if (!parsed) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "effort",
          content: `Unknown effort "${trimmed}". Use ${REASONING_EFFORT_LEVELS.join(
            ", ",
          )} or ${REASONING_EFFORT_OFF}.`,
          done: true,
        });
        return;
      }
      if (parsed.value === config.sessionEffort) {
        return;
      }
      await applyReasoningEffort(parsed.value);
    },
    [appendLine, applyReasoningEffort, config],
  );

  const handleYoloCommand = useCallback(
    async (args: string) => {
      if (runningRef.current) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "yolo",
          content: "Wait for the active turn to finish before changing yolo.",
          done: true,
        });
        return;
      }
      const trimmed = args.trim();
      if (!trimmed) {
        setPicker("yolo");
        return;
      }
      const enabled = parseYoloToggleArg(trimmed);
      if (enabled === undefined) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "yolo",
          content: `Unknown value "${trimmed}". Use on or off (or yes/no, true/false, enable/disable).`,
          done: true,
        });
        return;
      }
      const prev = isYoloEnabled(agent);
      if (prev === enabled) {
        return;
      }
      setYoloEnabled(agent, enabled);
      bumpSessionChrome();
    },
    [agent, appendLine, bumpSessionChrome],
  );

  const handleModeCommand = useCallback(
    async (args: string) => {
      if (runningRef.current) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "mode",
          content:
            "Wait for the active turn to finish before switching session mode.",
          done: true,
        });
        return;
      }
      const trimmed = args.trim();
      if (!trimmed) {
        setPicker("mode");
        return;
      }
      const mode = parseSessionModeArg(trimmed);
      if (!mode) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "mode",
          content: `Unknown mode "${trimmed}". Use agent, ask, plan, or design, or open the picker with /mode.`,
          done: true,
        });
        return;
      }
      const result = await transitionSessionMode(
        agent,
        mode as KnownSessionMode,
        {
          reason: "User selected this mode from the CLI.",
        },
      );
      if (result.already_active) {
        return;
      }
      appendSyntheticModeTransition(agent, result);
      await getAgentSessionManager(agent)?.saveSnapshot({
        target: agent,
        isLatest: true,
      });
      bumpSessionChrome();
    },
    [agent, appendLine, bumpSessionChrome],
  );

  const handleCompactCommand = useCallback(async () => {
    if (runningRef.current) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "compact",
        content:
          "Wait for the active turn to finish before compacting history.",
        done: true,
      });
      return;
    }

    try {
      const { compacted, before, after } = await compactConversation(
        agent,
        config.compaction.keep,
      );
      if (!compacted) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "compact",
          content: "Conversation history is already too short to compact.",
          done: true,
        });
        return;
      }

      await getAgentSessionManager(agent)?.saveSnapshot({
        target: agent,
        isLatest: true,
      });

      appendLine({
        id: nowId(),
        role: "system",
        title: "compact",
        content: `Compacted conversation history for future turns (${before} messages -> ${after}).`,
        done: true,
      });
    } catch (error) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "compact",
        content: error instanceof Error ? error.message : String(error),
        done: true,
      });
    }
  }, [agent, appendLine, config]);

  const handleNewCommand = useCallback(() => {
    if (runningRef.current) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "new",
        content:
          "Wait for the active turn to finish before starting a new session.",
        done: true,
      });
      return;
    }
    onNewSession();
    exit();
  }, [appendLine, exit, onNewSession]);

  const handleConfigCommand = useCallback(() => {
    if (runningRef.current) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "config",
        content:
          "Wait for the active turn to finish before launching configuration.",
        done: true,
      });
      return;
    }
    onConfigure();
    exit();
  }, [appendLine, exit, onConfigure]);

  const handleSessionsCommand = useCallback(async () => {
    if (runningRef.current) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "sessions",
        content:
          "Wait for the active turn to finish before switching sessions.",
        done: true,
      });
      return;
    }
    const rows = await listCliSessions();
    const filtered = rows.filter((row) => row.sessionId !== sessionId);
    if (filtered.length === 0) {
      appendLine({
        id: nowId(),
        role: "system",
        title: "sessions",
        content: "No saved sessions found for this project.",
        done: true,
      });
      return;
    }
    setSessionItems(
      filtered.map((row) => ({
        value: row.sessionId,
        label: `${row.title} • ${formatSessionAge(row.updatedAt)} • ${shortSessionId(
          row.sessionId,
        )}`,
      })),
    );
    setPicker("sessions");
  }, [appendLine, sessionId]);

  const handleResumeSessionCommand = useCallback(
    (nextSessionId: string) => {
      if (runningRef.current) {
        appendLine({
          id: nowId(),
          role: "system",
          title: "sessions",
          content:
            "Wait for the active turn to finish before switching sessions.",
          done: true,
        });
        return;
      }
      onResumeSession(nextSessionId);
      exit();
    },
    [appendLine, exit, onResumeSession],
  );

  const [voice] = useState(() => new VoiceController());
  const voiceContent = useCallback(
    (text: string) =>
      chatVoiceContent(
        voice,
        agent,
        text,
        !!metadataRef.current?.modality?.image,
      ),
    [voice, agent],
  );
  const runTurn = useCallback(
    async (prompt: PromptSubmission) => {
      const input = prompt.text.trim();
      const goal = parseGoal(input);
      if (goal === "") {
        appendLine({
          id: nowId(),
          role: "system",
          title: "goal",
          content: GOAL_USAGE,
          done: true,
        });
        return;
      }
      const trimmed = goal ? goalPrompt(goal) : input;
      if (!trimmed && prompt.attachments.length === 0) {
        return;
      }
      const attachmentBlocks = await attachmentPathsToPromptBlocks(
        prompt.attachments,
        { metadata: metadataRef.current },
      );

      setSuggestionId(undefined);
      setSuggestion(undefined);
      runningRef.current = true;
      setRunning(true);
      setTurnStartedAt(Date.now());
      setUsage(emptyTurnUsage());
      appendLine({
        id: nowId(),
        role: "user",
        content: [
          commandText(trimmed),
          ...prompt.attachments.map(attachmentLabel),
        ]
          .filter(Boolean)
          .join("\n\n"),
        done: true,
      });
      let nextSuggestion: string | undefined;
      try {
        clearRetryLine();
        if (attachmentBlocks.length) voice.session("chat")?.interrupt();
        const streamInput =
          attachmentBlocks.length > 0
            ? [
                new Message({
                  role: "user",
                  content: [
                    ...(trimmed ? [new TextBlock(trimmed)] : []),
                    ...attachmentBlocks,
                  ] as ContentBlock[],
                }),
              ]
            : voice.session("chat")
              ? [new Message({ role: "user", content: voiceContent(trimmed) })]
              : trimmed;
        const reportGoal = (content: string) => {
          finalizeThoughtLine();
          finalizeAssistantLine();
          appendLine({
            id: nowId(),
            role: "system",
            title: "goal",
            content,
            done: true,
          });
        };
        const run = async () => {
          for await (const event of agent.stream(streamInput)) {
            const e = event as AgentStreamEvent;
            switch (e.type) {
              case "beforeToolsEvent":
              case "agentResultEvent":
                voice.session("chat")?.output(e);
                break;
              case "contentBlockEvent": {
                const block = e.contentBlock as {
                  type?: string;
                  text?: string;
                  name?: string;
                  input?: unknown;
                };
                if (block.type === "textBlock") {
                  finalizeThoughtLine();
                  ensureAssistantLine();
                  commitAssistantBlock(block.text ?? "");
                } else if (block.type === "toolUseBlock") {
                  finalizeThoughtLine();
                  finalizeAssistantLine();
                  const toolId = nowId();
                  const toolUseId = getToolUseId(block);
                  if (toolUseId) {
                    toolLineIdsRef.current.set(toolUseId, toolId);
                  } else {
                    pendingToolLineIdsRef.current.push(toolId);
                  }
                  appendLine({
                    id: toolId,
                    role: "tool",
                    title: "tool",
                    toolName: block.name ?? "unknown",
                    content: stringifyUnknown(block.input ?? {}),
                    startedAt: Date.now(),
                    phase: "running",
                    done: false,
                  });
                }
                break;
              }
              case "toolResultEvent": {
                const resultContent = toToolResultText(e.result);
                const toolUseId = getToolUseId(e.result);
                const fileToolDisplay = takeFileToolDisplay(
                  agent.appState,
                  toolUseId,
                );
                let toolLineId = toolUseId
                  ? toolLineIdsRef.current.get(toolUseId)
                  : undefined;
                if (toolLineId && toolUseId) {
                  toolLineIdsRef.current.delete(toolUseId);
                }
                toolLineId ??= pendingToolLineIdsRef.current.shift();
                if (!toolLineId) {
                  const firstTrackedTool = toolLineIdsRef.current
                    .entries()
                    .next();
                  if (!firstTrackedTool.done) {
                    const [trackedToolUseId, trackedToolLineId] =
                      firstTrackedTool.value;
                    toolLineIdsRef.current.delete(trackedToolUseId);
                    toolLineId = trackedToolLineId;
                  }
                }
                if (toolLineId) {
                  let shellJobId: string | undefined;
                  try {
                    const parsed = JSON.parse(resultContent) as {
                      job_id?: string;
                    };
                    if (
                      typeof parsed.job_id === "string" &&
                      parsed.job_id.length > 0
                    ) {
                      shellJobId = parsed.job_id;
                    }
                  } catch {
                    // not JSON
                  }
                  updateLine(toolLineId, {
                    failed: e.result.status === "error",
                    finishedAt: Date.now(),
                    phase: "done",
                    done: true,
                    resultContent,
                    fileToolDisplay,
                    ...(shellJobId ? { shellJobId } : {}),
                  });
                } else {
                  appendLine({
                    id: nowId(),
                    role: "tool",
                    title: "tool",
                    toolName: "unknown",
                    content: "",
                    resultContent,
                    fileToolDisplay,
                    failed: e.result.status === "error",
                    finishedAt: Date.now(),
                    phase: "done",
                    done: true,
                  });
                }
                break;
              }
              case "toolStreamUpdateEvent":
                break;
              case "modelStreamUpdateEvent": {
                const modelEvent = (
                  e as {
                    event?: {
                      type?: string;
                      usage?: unknown;
                      metrics?: unknown;
                    };
                  }
                ).event;
                // A steered retry can start a new reply without a tool boundary.
                if (modelEvent?.type === "modelMessageStartEvent") {
                  genStartRef.current = null;
                  finalizeThoughtLine();
                  finalizeAssistantLine();
                }
                if (modelEvent?.type === "modelContentBlockDeltaEvent") {
                  const delta = (
                    modelEvent as {
                      delta?: { type?: string; text?: string };
                    }
                  ).delta;
                  if (delta?.type === "reasoningContentDelta" && delta.text) {
                    genStartRef.current ??= Date.now();
                    appendThoughtText(delta.text);
                  } else if (delta?.type === "textDelta" && delta.text) {
                    if (genStartRef.current === null) {
                      genStartRef.current = Date.now();
                    }
                    finalizeThoughtLine();
                    ensureAssistantLine();
                    appendAssistantText(delta.text);
                  }
                }
                if (modelEvent?.type === "modelMetadataEvent") {
                  // Normalize to the additive shape first: some providers
                  // (OpenAI, Vercel-backed) report input inclusive of cache
                  // reads, so `in`/`cin` would double-count without it.
                  const u = toAdditiveUsage(
                    (modelEvent.usage ?? {}) as Partial<Usage>,
                    agent.model,
                  );
                  const metricsData = (modelEvent.metrics ?? {}) as {
                    latencyMs?: number;
                  };
                  const lat = metricsData.latencyMs ?? 0;
                  // Token meter: input/cached-input show the latest request's
                  // usage (each request resends the full context, so those
                  // aren't additive — the context gauge already reflects
                  // overall window consumption). Output tokens are additive
                  // across every model request in the turn (thinking + tool
                  // calls + final text each generate new, non-overlapping
                  // tokens), so they're summed rather than overwritten.
                  const inputTokens = u.inputTokens ?? 0;
                  const outputTokens = u.outputTokens ?? 0;
                  const cacheRead = u.cacheReadInputTokens ?? 0;
                  const cacheWrite = u.cacheWriteInputTokens ?? 0;
                  const hasCacheRead = u.cacheReadInputTokens !== undefined;
                  const hasCacheWrite = u.cacheWriteInputTokens !== undefined;
                  // Output tokens/sec over the generation window (first output
                  // delta of this request through its metadata event) — excludes
                  // time-to-first-token and any tool/approval time between requests.
                  const genStart = genStartRef.current;
                  genStartRef.current = null;
                  const tokensPerSecond =
                    genStart !== null && outputTokens > 0
                      ? outputTokens /
                        Math.max((Date.now() - genStart) / 1000, 0.001)
                      : undefined;
                  setUsage((prev) => {
                    const totalOutputTokens = prev.outputTokens + outputTokens;
                    return {
                      inputTokens,
                      outputTokens: totalOutputTokens,
                      totalTokens:
                        inputTokens +
                        cacheRead +
                        cacheWrite +
                        totalOutputTokens,
                      ...(hasCacheRead && { cacheReadInputTokens: cacheRead }),
                      ...(hasCacheWrite && {
                        cacheWriteInputTokens: cacheWrite,
                      }),
                      latencyMs: prev.latencyMs + lat,
                      tokensPerSecond,
                    };
                  });
                  // Session cost accrues per request at the current model's
                  // resolved rates; once a request runs unpriced the total is
                  // incomplete and the cost display stops for the session.
                  const rates = metadataRef.current;
                  const contextUsed = contextTokensFromUsage(u);
                  const hasTokens = contextUsed + (u.outputTokens ?? 0) > 0;
                  if (hasTokens) {
                    setBillingMeter((prev) => ({
                      costUsd: rates?.costs
                        ? prev.costUsd + computeUsageCostUsd(u, rates.costs)
                        : prev.costUsd,
                      unpriced: prev.unpriced || !rates?.costs,
                      contextUsed,
                    }));
                  }
                }
                break;
              }
              default:
                break;
            }
          }
        };
        await runAgentTurn(agent, goal, reportGoal, run, {
          steering,
          status: setActiveGoal,
        });
        if (
          !voice.active &&
          !queuedPromptsRef.current.length &&
          config.suggestions !== "off"
        )
          nextSuggestion = suggestionsFor(agent)?.id;
      } catch (error) {
        voice.session("chat")?.interrupt();
        clearRetryLine();
        // Cancel during model-retry backoff throws AbortError; don't surface it
        // as a turn failure.
        const cancelled =
          agent.cancelSignal.aborted ||
          (error instanceof Error &&
            (error.name === "AbortError" || error.name === "CancelledError"));
        if (!cancelled) {
          appendLine({
            id: nowId(),
            role: "system",
            title: "error",
            content: error instanceof Error ? error.message : String(error),
            done: true,
          });
        }
      } finally {
        clearRetryLine();
        finalizeThoughtLine();
        finalizeAssistantLine();
        for (const toolLineId of toolLineIdsRef.current.values()) {
          updateLine(toolLineId, { phase: "done", done: true });
        }
        for (const toolLineId of pendingToolLineIdsRef.current) {
          updateLine(toolLineId, { phase: "done", done: true });
        }
        toolLineIdsRef.current.clear();
        pendingToolLineIdsRef.current = [];
        runningRef.current = false;
        setRunning(false);
        setSuggestionId(nextSuggestion);
        setActiveGoal(null);
        setTurnStartedAt(null);
      }
    },
    [
      voice,
      voiceContent,
      config,
      steering,
      appendAssistantText,
      appendThoughtText,
      appendLine,
      agent,
      ensureAssistantLine,
      finalizeAssistantLine,
      finalizeThoughtLine,
      updateLine,
    ],
  );

  const runTurnRef = useRef(runTurn);
  useEffect(() => {
    runTurnRef.current = runTurn;
  }, [runTurn]);

  const queueRef = useRef<fastq.queueAsPromised<QueuedPrompt, void> | null>(
    null,
  );
  if (!queueRef.current) {
    queueRef.current = fastq.promise(async (item: QueuedPrompt) => {
      if (skippedQueueIdsRef.current.delete(item.id)) {
        return;
      }
      if (mountedRef.current) {
        setQueuedPrompts((prev) =>
          prev.filter((entry) => entry.id !== item.id),
        );
      }
      await runTurnRef.current(item.prompt);
    }, 1);
  }

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      queueRef.current?.kill();
    };
  }, []);

  const pushPrompt = useCallback(
    (value: string | PromptSubmission): boolean => {
      const normalized = normalizePromptSubmission(value);
      const trimmed = normalized.text.trim();
      if (!trimmed && normalized.attachments.length === 0) {
        return false;
      }
      const item: QueuedPrompt = {
        id: nowId(),
        prompt: { ...normalized, text: trimmed },
      };
      setQueuedPrompts((prev) => [...prev, item]);
      queueRef.current?.resume();
      void queueRef.current?.push(item).catch((error) => {
        if (!mountedRef.current) {
          return;
        }
        setQueuedPrompts((prev) =>
          prev.filter((entry) => entry.id !== item.id),
        );
        appendLine({
          id: nowId(),
          role: "system",
          title: "error",
          content: error instanceof Error ? error.message : String(error),
          done: true,
        });
      });
      return true;
    },
    [appendLine],
  );

  useEffect(() => {
    if (prompt && !initialRanRef.current) {
      initialRanRef.current = true;
      pushPrompt(prompt);
    }
  }, [prompt, pushPrompt]);

  const { sharing, caption, stopVoice, voiceCommand } = useChatVoice({
    voice,
    agent,
    steering,
    runningRef,
    queueRef,
    review: Boolean(pendingApproval || pendingQuestion || picker),
    images: !!metadata?.modality?.image,
    voiceContent,
    appendLine,
    pushPrompt,
  });
  const onSubmit = useCallback(
    (value: PromptSubmission) => {
      if (pendingApproval || pendingQuestion) {
        return;
      }
      const trimmed = value.text.trim();
      const question = sideQuestion(trimmed);
      if (question !== undefined) {
        if (value.attachments.length) {
          appendLine({
            id: nowId(),
            role: "system",
            title: "Side chat",
            content: "Remove attachments to ask a side question.",
            done: true,
          });
          return;
        }
        setInput("");
        setSide({ question });
        setSideOpen(true);
        return;
      }
      if (runningRef.current && parseGoal(trimmed) === "") {
        appendLine({
          id: nowId(),
          role: "system",
          title: "goal",
          content: GOAL_USAGE,
          done: true,
        });
        return;
      }
      if (
        runningRef.current &&
        !trimmed &&
        value.attachments.length === 0 &&
        queuedPromptsRef.current.length > 0
      ) {
        const queued = queuedPromptsRef.current;
        queuedPromptsRef.current = [];
        for (const item of queued) {
          skippedQueueIdsRef.current.add(item.id);
        }
        setQueuedPrompts([]);
        if (steering.queue(queued.map((item) => item.prompt))) {
          voice.session("chat")?.interrupt();
          const goals = queued.filter(({ prompt }) => parseGoal(prompt.text));
          for (const { prompt } of goals) {
            appendLine({
              id: nowId(),
              role: "user",
              content: [
                prompt.text.trim(),
                ...prompt.attachments.map(attachmentLabel),
              ].join("\n\n"),
              done: true,
            });
          }
          const other = queued.length - goals.length;
          if (other) {
            appendLine({
              id: nowId(),
              role: "system",
              title: "steering",
              content: `Steered the active turn with ${other} queued prompt${other === 1 ? "" : "s"}.`,
              done: true,
            });
          }
        }
        setInput("");
        return;
      }
      const command = parseChatCommand(value.text);
      if (command && value.attachments.length === 0) {
        if (command.name === "trust") {
          try {
            if (command.args)
              throw Error(
                "Use /trust without arguments to trust the current project.",
              );
            const { root } = setProjectTrust(true);
            appendLine({
              id: nowId(),
              role: "system",
              title: "trust",
              content: `Trusted ${root}. Project approvals are enabled. Start a new chat to load hooks and MCP servers.`,
              done: true,
            });
          } catch (error) {
            appendLine({
              id: nowId(),
              role: "system",
              title: "trust",
              content:
                error instanceof Error
                  ? error.message
                  : "Could not trust project.",
              done: true,
            });
          }
          setInput("");
          return;
        }
        if (command.name === "agents") {
          setPanel("agents");
          setInput("");
          return;
        }
        if (command.name === "plugins") {
          void import("../core/plugins/index.js")
            .then(({ PluginRegistry, describeInstallation }) => {
              const lines = new PluginRegistry()
                .list()
                .map(describeInstallation);
              setPanel([
                {
                  title: "Installed plugins",
                  body: [
                    ...(lines.length ? lines : ["No plugins installed."]),
                    "",
                    "Manage with hooman plugin --help. Changes apply to new sessions.",
                  ].join("\n"),
                },
              ]);
            })
            .catch(() =>
              setPanel([
                { title: "Plugins", body: "Cannot read the plugin registry." },
              ]),
            );
          setInput("");
          return;
        }
        if (["status", "help", "tools"].includes(command.name)) {
          if (command.name === "status") setDetails((previous) => !previous);
          else if (command.name === "tools") {
            const pages = lines
              .filter((line) => line.role === "tool" && line.done)
              .reverse()
              .map((line) => ({
                title:
                  (line.toolName ?? "Tool") + (line.failed ? " · Failed" : ""),
                body:
                  "Input\n" +
                  displayToolValue(line.content) +
                  "\n\nResult\n" +
                  displayToolValue(
                    line.resultContent ??
                      line.liveOutput ??
                      "No result reported",
                  ),
              }));
            setPanel(
              pages.length
                ? pages
                : [
                    {
                      title: "Tool activity",
                      body: "No completed calls in this session.",
                    },
                  ],
            );
          } else
            setPanel([
              {
                title: "Keyboard shortcuts",
                body: [
                  "Ctrl+O   Expand or collapse recent tool calls",
                  "Tab         Accept suggestion · Esc Dismiss",
                  "Shift+Tab   Cycle reasoning effort",
                  "Shift+Enter or \\+Enter   New line",
                  "Esc   Cancel turn or close picker",
                  "Enter   Send or queue a message",
                  "Empty Enter   Steer with queued messages",
                  "/   Filter a long menu · Ctrl+U Clear",
                  "",
                  "Chat commands",
                  ...SLASH_COMMANDS.map(
                    (item) => "/" + item.name + "  " + item.description,
                  ),
                ].join("\n"),
              },
            ]);
          setInput("");
          return;
        }
        if (command.name === "voice") {
          voiceCommand(command.args.toLowerCase());
          setInput("");
          return;
        }
        if (command.name === "init") {
          if (pushPrompt(initPrompt(command.args))) {
            setInput("");
          }
          return;
        }
        if (command.name === "model") {
          void handleModelCommand(command.args);
          setInput("");
          return;
        }
        if (command.name === "yolo") {
          void handleYoloCommand(command.args);
          setInput("");
          return;
        }
        if (command.name === "mode") {
          void handleModeCommand(command.args);
          setInput("");
          return;
        }
        if (command.name === "effort") {
          void handleEffortCommand(command.args);
          setInput("");
          return;
        }
        if (command.name === "compact") {
          void handleCompactCommand();
          setInput("");
          return;
        }
        if (command.name === "config") {
          handleConfigCommand();
          setInput("");
          return;
        }
        if (command.name === "new") {
          handleNewCommand();
          setInput("");
          return;
        }
        if (command.name === "sessions") {
          void handleSessionsCommand();
          setInput("");
          return;
        }
        if (command.name === "tasks") {
          setPendingStopJob(null);
          setPicker("tasks");
          setInput("");
          return;
        }
        if (skillCommands.some((skill) => skill.name === command.name)) {
          if (pushPrompt(skillCommandPrompt(command.name, command.args))) {
            setInput("");
          }
          return;
        }
      }
      if (pushPrompt(value)) {
        setInput("");
      }
    },
    [
      appendLine,
      lines,
      voice,
      voiceCommand,
      handleModelCommand,
      handleCompactCommand,
      handleConfigCommand,
      handleEffortCommand,
      handleModeCommand,
      handleNewCommand,
      handleSessionsCommand,
      handleYoloCommand,
      pendingApproval,
      pendingQuestion,
      pushPrompt,
      skillCommands,
      steering,
    ],
  );

  const allowSuggestion =
    !input &&
    !running &&
    !picker &&
    !panel &&
    !pendingApproval &&
    !pendingQuestion &&
    !voice.active &&
    !sideOpen &&
    !queuedPrompts.length;
  useEffect(() => {
    const service = suggestionsFor(agent);
    if (!service || !suggestionId) return;
    if (!allowSuggestion) {
      service.cancel(suggestionId);
      setSuggestionId(undefined);
      setSuggestion(undefined);
      return;
    }
    let disposed = false;
    const timer = setTimeout(() => {
      void service.request(suggestionId, config.suggestions).then((text) => {
        if (!disposed) setSuggestion(text);
      });
    }, suggestionDelayMs);
    return () => {
      disposed = true;
      clearTimeout(timer);
      service.cancel(suggestionId);
    };
  }, [agent, config, suggestionId, allowSuggestion]);

  useInput(
    (inputKey, key) => {
      if (
        voice.active &&
        (key.escape || (key.ctrl && inputKey.toLowerCase() === "c"))
      ) {
        queueRef.current?.pause();
        if (runningRef.current) agent.cancel();
        stopVoice();
        return;
      }
      if (isMouseInput(inputKey)) {
        return;
      }
      if (
        (key.escape || (key.tab && key.shift)) &&
        suggestion &&
        allowSuggestion
      ) {
        setSuggestion(undefined);
        setSuggestionId(undefined);
        if (key.escape) return;
      }
      // Shift+Tab cycles reasoning effort up (wrapping off -> minimal -> low ->
      // medium -> high -> off). The change persists to the active model's
      // provider config and rebuilds the live model. Ctrl/Cmd+,/. can't be
      // detected in a terminal TUI, so Shift+Tab is used instead.
      if (key.tab && key.shift) {
        void cycleReasoningEffort(1);
        return;
      }
      // Scrolling is handled natively by the terminal: finished transcript
      // lines are flushed to real scrollback via <Static>, so the user scrolls
      // with their mouse/trackpad/terminal like any other command output.
      if (key.ctrl && inputKey.toLowerCase() === "c") {
        if (runningRef.current) {
          agent.cancel();
          return;
        }
        if (picker) {
          setPicker(null);
          setPendingStopJob(null);
          return;
        }
        onExit();
        exit();
        return;
      }
      if (key.escape) {
        if (picker) {
          setPicker(null);
          setPendingStopJob(null);
          return;
        }
        if (runningRef.current) {
          agent.cancel();
          return;
        }
        onExit();
        exit();
      }
    },
    // Keep active while a turn runs so Esc / Ctrl+C can call `agent.cancel()`.
    // When `running` was false here, keys never reached this handler during streaming.
    { isActive: !pendingApproval && !pendingQuestion && !panel && !sideOpen },
  );

  const elapsedLabel = useMemo(() => {
    const seconds = Math.floor(turnElapsedMs / 1000);
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }, [turnElapsedMs]);

  const inputHint = running
    ? queuedPrompts.length
      ? "Enter on empty line steers · Esc Cancel"
      : "Enter Queue · Esc Cancel"
    : windowSize.columns < 62
      ? "Shift+Enter Newline · /help"
      : "Shift+Enter Newline · /help Shortcuts · /status Details";

  const committedCount = useMemo(() => scrollbackCount(lines), [lines]);
  const committedLines = useMemo(
    () => lines.slice(0, committedCount),
    [lines, committedCount],
  );
  const liveLines = useMemo(
    () => lines.slice(committedCount),
    [lines, committedCount],
  );

  const viewingAgent =
    (panel === "agents" || sideOpen) && !pendingApproval && !pendingQuestion;
  const isEmpty = lines.length === 0;
  const contextWindow = modelContextWindow(agent.model, metadata?.context);

  return (
    <Box flexDirection="column" width="100%">
      <Static items={committedLines}>
        {(line) => (
          <Box key={line.id} paddingX={1}>
            <TranscriptLine
              line={line}
              assistantName={config.name}
              reasoningDisplay={config.reasoning}
              agent={agent}
            />
          </Box>
        )}
      </Static>
      <Box flexDirection="column" width="100%" paddingX={1}>
        {isEmpty &&
          !sideOpen &&
          !panel &&
          !picker &&
          !slashMenu &&
          !pendingApproval &&
          !pendingQuestion && (
            <EmptyChatBanner model={currentModelLabel(config)} />
          )}
        {!viewingAgent && (
          <LiveTranscript
            interactive={
              !panel &&
              !picker &&
              !pendingApproval &&
              !pendingQuestion &&
              !slashMenu
            }
            lines={liveLines}
            assistantName={config.name}
            reasoningDisplay={config.reasoning}
            agent={agent}
          />
        )}
        {caption && !viewingAgent ? (
          <Box height={1}>
            <Box flexShrink={0}>
              <Text color={voice.active ? theme.success : theme.warning}>
                {voice.active ? "● " : ""}
              </Text>
              <Text color={voice.active ? theme.secondary : theme.warning}>
                {voice.active ? "Voice" : "Mic off"}
                {voice.active && sharing ? " · Screen on" : ""} ·{" "}
              </Text>
            </Box>
            <Box flexShrink={1}>
              <Text
                color={voice.active ? theme.secondary : theme.warning}
                wrap="truncate-start"
              >
                {caption.replace(/\s+/g, " ")}
              </Text>
            </Box>
          </Box>
        ) : null}
        {!panel && active.length > 0 && (
          <Text color={theme.secondary} wrap="truncate-end">
            ● {active.length} {active.length === 1 ? "subagent" : "subagents"} ·
            /agents ·{" "}
            {active
              .map(
                (run) =>
                  run.name + " · " + (run.entries.at(-1)?.tool ?? run.status),
              )
              .join("   ")}
          </Text>
        )}
        {side && (
          <SideChat
            agent={agent}
            sessionId={sessionId}
            initial={side}
            mainBusy={running}
            hidden={!sideOpen || !!pendingApproval || !!pendingQuestion}
            onClose={() => setSideOpen(false)}
            onSend={(text) => {
              const message = handoffText(text);
              if (
                runningRef.current &&
                steering.queue([{ text: message, attachments: [] }])
              ) {
                voice.session("chat")?.interrupt();
                appendLine({
                  id: nowId(),
                  role: "user",
                  content: message,
                  done: true,
                });
              } else pushPrompt(message);
              setSideOpen(false);
            }}
          />
        )}
        {sideOpen && !pendingApproval && !pendingQuestion ? null : panel &&
          !pendingApproval &&
          !pendingQuestion ? (
          panel === "agents" ? (
            <SubagentTranscript
              runs={runs}
              onStop={(id) => {
                stopSubagent(agent, id);
              }}
              onClose={() => setPanel(null)}
            />
          ) : (
            <DetailPanel pages={panel} onClose={() => setPanel(null)} />
          )
        ) : (
          <BottomChrome
            goal={activeGoal}
            details={details}
            voiceActive={voice.active}
            config={config}
            running={running}
            currentModel={currentModelLabel(config)}
            reasoningEffort={config.sessionEffort}
            yoloOn={isYoloEnabled(agent)}
            sessionMode={getModeState(agent).mode}
            elapsedLabel={elapsedLabel}
            totalTools={totalTools}
            skillsFound={skillsFound}
            manager={manager}
            mcpNeedsAttention={mcpNeedsAttention}
            usage={usage}
            contextUsage={
              contextWindow !== undefined &&
              billingMeter.contextUsed !== undefined
                ? { used: billingMeter.contextUsed, size: contextWindow }
                : undefined
            }
            costUsd={
              metadata?.costs !== undefined &&
              !billingMeter.unpriced &&
              billingMeter.contextUsed !== undefined
                ? billingMeter.costUsd
                : undefined
            }
            downloadProgress={downloadProgress}
            todoState={todoState}
            shellJobs={shellJobState.jobs}
            pendingStopJob={pendingStopJob}
            queuedPrompts={queuedPrompts}
            pendingApproval={Boolean(pendingApproval)}
            approvalRequest={pendingApproval}
            pendingQuestion={pendingQuestion}
            picker={picker}
            sessionItems={sessionItems}
            slashCommands={slashCommands}
            slashHighlightIndex={slashHighlightIndex}
            input={input}
            suggestion={allowSuggestion ? suggestion : undefined}
            inputHint={
              allowSuggestion && suggestion
                ? "Tab Accept · Esc Dismiss"
                : inputHint
            }
            slashMenu={slashMenu}
            onApprovalDecision={(decision, reason) =>
              pendingApproval &&
              approvals.decide(pendingApproval.id, decision, reason)
            }
            onQuestionAnswer={(answer) =>
              pendingQuestion && questions.answer(pendingQuestion.id, answer)
            }
            onQuestionDismiss={() =>
              pendingQuestion && questions.dismiss(pendingQuestion.id)
            }
            onModelSelect={(name) => {
              setPicker(null);
              void handleModelCommand(name);
            }}
            onEffortSelect={(value) => {
              setPicker(null);
              void handleEffortCommand(value);
            }}
            onYoloSelect={(value) => {
              setPicker(null);
              void handleYoloCommand(value);
            }}
            onModeSelect={(value) => {
              setPicker(null);
              void handleModeCommand(value);
            }}
            onSessionSelect={(value) => {
              setPicker(null);
              handleResumeSessionCommand(value);
            }}
            onTaskSelect={(jobId) => {
              const job = shellJobState.jobs.find(
                (entry) => entry.id === jobId,
              );
              if (!job) {
                setPicker(null);
                setPendingStopJob(null);
                return;
              }
              setPendingStopJob(job);
              setPicker("stop-task");
            }}
            onStopTaskConfirm={(confirm) => {
              const job = pendingStopJob;
              setPicker(null);
              setPendingStopJob(null);
              if (!confirm || !job) {
                return;
              }
              void (async () => {
                try {
                  await getShellJobManager(agent).stop(job.id);
                  appendLine({
                    id: nowId(),
                    role: "system",
                    title: "tasks",
                    content: `Stopped ${job.id} (${job.description}).`,
                    done: true,
                  });
                } catch (error) {
                  appendLine({
                    id: nowId(),
                    role: "system",
                    title: "tasks",
                    content: `Failed to stop ${job.id}: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                    done: true,
                  });
                }
              })();
            }}
            onInputChange={setInput}
            onSubmit={onSubmit}
          />
        )}
      </Box>
    </Box>
  );
}
