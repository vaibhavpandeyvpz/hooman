import { parseVoiceCommand } from "../../core/voice/commands";
import { handoffText, type SideExchange } from "../../core/side/types";
import type { GoalStatus } from "../../core/prompts/goal";
import { createSignal } from "solid-js";
import { createStore, produce, reconcile } from "solid-js/store";
import type {
  PlanEntry,
  SessionConfigOption,
  ToolCallContent,
} from "@agentclientprotocol/sdk";
import type {
  AttachmentInfo,
  CommandInfo,
  ContextUsageInfo,
  CostInfo,
  EditInfo,
  ModelDownloadInfo,
  ModelRetryInfo,
  OutboundMessage,
  PermissionOptionInfo,
  PlanEditorStateInfo,
  QueuedPromptInfo,
  SessionRowInfo,
  ShellJobInfo,
  TabInfo,
  TokenTotals,
  WebviewRoute,
} from "../src/shared/protocol";
import type {
  ConfigEditorStateInfo,
  McpEditorStateInfo,
  SkillsViewStateInfo,
} from "../src/shared/settings";
import type { SubagentSnapshot } from "../../core/subagents/types";
import { initialRoute, onHostMessage, post } from "./lib/vscode-api";
import { estimateTokens } from "./lib/format";

// Explicit jumps are separate from following a live reply while the reader is at the bottom.
const [stickToBottomRequest, setStickToBottomRequest] = createSignal(0);

export function stickToBottomRequestId(): number {
  return stickToBottomRequest();
}

export function requestStickToBottom(sessionId?: string): void {
  if (sessionId !== undefined && sessionId !== state.activeSessionId) return;
  setStickToBottomRequest((n) => n + 1);
}

// ACP `ToolCallStatus` is pending/in_progress/completed/failed. `cancelled` is
// a client-local UI state we apply when the user aborts a turn (the protocol
// has no cancelled tool status); it is never sent over the wire.
export type ToolCallStatusUi =
  "pending" | "in_progress" | "completed" | "failed" | "cancelled";

export type TranscriptItem =
  | {
      kind: "user";
      id: string;
      text: string;
      attachments?: AttachmentInfo[];
      /**
       * This turn's ACP `messageId` (agent-generated, per the MessageId
       * RFD), stamped once the host forwards the agent's own echo — see
       * `"turnStarted"` below. Undefined for replayed history, so revert is
       * only offered for turns run in this extension host session.
       */
      messageId?: string;
    }
  | { kind: "assistant"; id: string; text: string }
  | {
      kind: "thought";
      id: string;
      text: string;
      startedAt: number;
      finishedAt: number | null;
    }
  | {
      kind: "tool";
      id: string;
      title: string;
      toolKind?: string;
      subagent?: SubagentSnapshot;
      status: ToolCallStatusUi;
      locations?: { path: string; line?: number | null }[];
      rawInput?: unknown;
      content: ToolCallContent[];
      live: boolean;
    }
  | {
      kind: "permission";
      id: string;
      title: string;
      detail?: string;
      options: PermissionOptionInfo[];
      question?: boolean;
      expiresAt?: number;
      resolvedNote: string | null;
    }
  | {
      kind: "retry";
      id: string;
      retryInSeconds: number;
      attempt: number;
      maxAttempts: number;
      error: string;
      errorDetail?: string;
    }
  | { kind: "error"; id: string; message: string };

export type Activity =
  | { type: "idle" }
  | { type: "thinking" }
  | { type: "streaming" }
  | { type: "tool"; title: string };

type SessionUiState = {
  side: {
    open: boolean;
    loaded: boolean;
    draft: string;
    review?: string;
    permissions: Extract<TranscriptItem, { kind: "permission" }>[];
    exchanges: SideExchange[];
    pending?: SideExchange;
    request?: string;
    error?: string;
  };
  items: TranscriptItem[];
  viewingSubagent?: string;
  busy: boolean;
  stopping: boolean;
  promptStartedAt: number | null;
  activity: Activity;
  configOptions: SessionConfigOption[];
  commands: CommandInfo[];
  goal: GoalStatus | null;
  plan: PlanEntry[];
  edits: EditInfo[];
  usage: TokenTotals | null;
  context: ContextUsageInfo | null;
  cost: CostInfo | null;
  download: ModelDownloadInfo | null;
  retry: ModelRetryInfo | null;
  queue: QueuedPromptInfo[];
  suggestion?: { id: string; text?: string; requested?: boolean };
  composerText: string;
  editDraft: string | null;
  attachments: AttachmentInfo[];
  loadingSession: string | null;
  shellJobs: ShellJobInfo[];
};

type SessionRuntime = {
  hiddenToolCalls: Set<string>;
  openStreamId: string | null;
  assistantMessageId?: string;
  openStreamKind: "assistant" | "thought" | null;
  openUserMessageId: string | null;
  openUserItemId: string | null;
  pendingPermissions: Set<string>;
  retryItemId: string | null;
};

interface State {
  voice: { active: boolean; text: string; screen?: boolean; live?: boolean };
  route: WebviewRoute;
  planView: PlanEditorStateInfo | null;
  configEditorView: ConfigEditorStateInfo | null;
  mcpEditorView: McpEditorStateInfo | null;
  skillsView: SkillsViewStateInfo | null;
  activeSessionId: string | null;
  tabs: TabInfo[];
  sessions: Record<string, SessionUiState>;
  sessionsOpen: boolean;
  persistedSessions: SessionRowInfo[];
  onboardingPhase:
    "idle" | "listing" | "writing" | "validated" | "done" | "error";
  onboardingMessage: string | null;
}

function createSessionState(): SessionUiState {
  return {
    side: {
      open: false,
      loaded: false,
      draft: "",
      exchanges: [],
      permissions: [],
    },
    items: [],
    busy: false,
    stopping: false,
    promptStartedAt: null,
    activity: { type: "idle" },
    configOptions: [],
    commands: [],
    goal: null,
    plan: [],
    edits: [],
    usage: null,
    context: null,
    cost: null,
    download: null,
    retry: null,
    queue: [],
    composerText: "",
    editDraft: null,
    attachments: [],
    loadingSession: null,
    shellJobs: [],
  };
}

function createRuntime(): SessionRuntime {
  return {
    hiddenToolCalls: new Set<string>(),
    openStreamId: null,
    openStreamKind: null,
    openUserMessageId: null,
    openUserItemId: null,
    pendingPermissions: new Set<string>(),
    retryItemId: null,
  };
}

const [state, setState] = createStore<State>({
  voice: { active: false, text: "" },
  route: initialRoute,
  planView: null,
  configEditorView: null,
  mcpEditorView: null,
  skillsView: null,
  activeSessionId: null,
  tabs: [],
  sessions: {},
  sessionsOpen: false,
  persistedSessions: [],
  onboardingPhase: "idle",
  onboardingMessage: null,
});

export { setState, state };

export function onboardingBusy(): boolean {
  return (
    state.onboardingPhase === "listing" || state.onboardingPhase === "writing"
  );
}

export function onboardingError(): string | null {
  return state.onboardingPhase === "error" ? state.onboardingMessage : null;
}

export function onboardingStatus(): string | null {
  if (
    state.onboardingPhase === "listing" ||
    state.onboardingPhase === "writing"
  ) {
    return state.onboardingMessage;
  }
  return null;
}

const runtimes = new Map<string, SessionRuntime>();
const adoptedSessionIds = new Map<string, string>();

function resolveSessionId(sessionId: string): string {
  return adoptedSessionIds.get(sessionId) ?? sessionId;
}

function activeSessionId(): string | null {
  return state.activeSessionId;
}

function ensureSession(sessionId: string): void {
  if (!state.sessions[sessionId]) {
    setState("sessions", sessionId, createSessionState());
  }
  if (!runtimes.has(sessionId)) {
    runtimes.set(sessionId, createRuntime());
  }
}

function getRuntime(sessionId: string): SessionRuntime {
  let runtime = runtimes.get(sessionId);
  if (!runtime) {
    runtime = createRuntime();
    runtimes.set(sessionId, runtime);
  }
  return runtime;
}

function activeSession(): SessionUiState {
  const sessionId = activeSessionId();
  return sessionId
    ? (state.sessions[sessionId] ?? createSessionState())
    : createSessionState();
}

export function activeTab(): TabInfo | null {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return null;
  }
  return state.tabs.find((tab) => tab.sessionId === sessionId) ?? null;
}

export function isActiveSessionLoading(): boolean {
  const tab = activeTab();
  return Boolean(tab?.loading || sessionState().loadingSession);
}

export function sessionState(): SessionUiState {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return createSessionState();
  }
  ensureSession(sessionId);
  return state.sessions[sessionId];
}

function pushItem(sessionId: string, item: TranscriptItem): void {
  ensureSession(sessionId);
  setState("sessions", sessionId, "items", (items) => [...items, item]);
}

function itemIndex(sessionId: string, id: string): number {
  return (state.sessions[sessionId]?.items ?? []).findIndex(
    (item) => item.id === id,
  );
}

function breakStream(sessionId: string): void {
  const runtime = getRuntime(sessionId);
  if (runtime.openStreamKind === "thought" && runtime.openStreamId) {
    finalizeThought(sessionId, runtime.openStreamId);
  }
  runtime.openStreamId = null;
  runtime.assistantMessageId = undefined;
  runtime.openStreamKind = null;
  runtime.openUserMessageId = null;
  runtime.openUserItemId = null;
}

function finalizeThought(sessionId: string, id: string): void {
  const index = itemIndex(sessionId, id);
  if (index === -1) {
    return;
  }
  setState("sessions", sessionId, "items", index, (item) =>
    item.kind === "thought" && item.finishedAt === null
      ? { ...item, finishedAt: Date.now() }
      : item,
  );
}

function addUserMessage(
  sessionId: string,
  text: string,
  attachments?: AttachmentInfo[],
): void {
  breakStream(sessionId);
  pushItem(sessionId, {
    kind: "user",
    id: crypto.randomUUID(),
    text,
    ...(attachments?.length ? { attachments } : {}),
  });
}

function appendToUserMessage(
  sessionId: string,
  messageId: string | undefined,
  part: { text?: string; attachment?: AttachmentInfo },
): void {
  ensureSession(sessionId);
  const runtime = getRuntime(sessionId);
  const isContinuation =
    messageId !== undefined &&
    messageId === runtime.openUserMessageId &&
    runtime.openUserItemId !== null &&
    itemIndex(sessionId, runtime.openUserItemId) !== -1;
  if (!isContinuation) {
    breakStream(sessionId);
    const id = crypto.randomUUID();
    pushItem(sessionId, {
      kind: "user",
      id,
      text: "",
    });
    runtime.openUserItemId = id;
    runtime.openUserMessageId = messageId ?? null;
  }
  setState(
    "sessions",
    sessionId,
    "items",
    itemIndex(sessionId, runtime.openUserItemId!),
    produce((item) => {
      if (item.kind !== "user") {
        return;
      }
      if (part.text) {
        item.text = item.text ? `${item.text}\n\n${part.text}` : part.text;
      }
      if (part.attachment) {
        item.attachments = [...(item.attachments ?? []), part.attachment];
      }
    }),
  );
}

function base64FromText(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function nameFromUri(uri: string, fallback: string): string {
  try {
    const path = decodeURIComponent(new URL(uri).pathname);
    const tail = path.split("/").pop();
    return tail && tail.length > 0 ? tail : fallback;
  } catch {
    return fallback;
  }
}

function extensionFromMime(mime: string): string {
  const subtype = mime.split(";")[0]?.split("/")[1] ?? "";
  return subtype ? `.${subtype.replace(/^x-/, "")}` : "";
}

type SessionUpdatePayload = Extract<
  OutboundMessage,
  { type: "update" }
>["update"];

type UserChunkContent = Extract<
  SessionUpdatePayload,
  { sessionUpdate: "user_message_chunk" }
>["content"];

function userChunkToPart(
  content: UserChunkContent,
): { text?: string; attachment?: AttachmentInfo } | null {
  switch (content?.type) {
    case "text":
      return { text: content.text };
    case "audio":
      return { text: `[Audio attachment: ${content.mimeType}]` };
    case "image":
      return {
        attachment: {
          id: crypto.randomUUID(),
          name: `image${extensionFromMime(content.mimeType) || ".png"}`,
          kind: "image",
          data: content.data,
          mimeType: content.mimeType,
        },
      };
    case "resource": {
      const resource = content.resource;
      const name = nameFromUri(resource.uri, "attachment");
      const mimeType = resource.mimeType ?? undefined;
      const data =
        "blob" in resource ? resource.blob : base64FromText(resource.text);
      return {
        attachment: {
          id: crypto.randomUUID(),
          name,
          kind: mimeType?.startsWith("image/") ? "image" : "file",
          data,
          mimeType,
        },
      };
    }
    case "resource_link": {
      const path = content.uri.startsWith("file://")
        ? decodeURIComponent(new URL(content.uri).pathname)
        : undefined;
      return {
        attachment: {
          id: crypto.randomUUID(),
          name: content.name || nameFromUri(content.uri, "attachment"),
          kind: content.mimeType?.startsWith("image/") ? "image" : "file",
          path,
          mimeType: content.mimeType ?? undefined,
        },
      };
    }
    default:
      return null;
  }
}

function appendAssistantText(
  sessionId: string,
  text: string,
  messageId?: string,
): void {
  ensureSession(sessionId);
  const runtime = getRuntime(sessionId);
  // Steering can start another assistant message without an intervening tool.
  if (
    runtime.openStreamKind === "thought" ||
    (messageId &&
      runtime.assistantMessageId &&
      messageId !== runtime.assistantMessageId)
  ) {
    breakStream(sessionId);
  }
  if (runtime.openStreamKind !== "assistant") {
    const id = crypto.randomUUID();
    pushItem(sessionId, { kind: "assistant", id, text: "" });
    runtime.openStreamId = id;
    runtime.openStreamKind = "assistant";
  }
  if (messageId) runtime.assistantMessageId = messageId;
  const id = runtime.openStreamId!;
  setState(
    "sessions",
    sessionId,
    "items",
    itemIndex(sessionId, id),
    produce((item) => {
      if (item.kind === "assistant") {
        item.text += text;
      }
    }),
  );
  setState("sessions", sessionId, "activity", { type: "streaming" });
}

function appendThoughtText(sessionId: string, text: string): void {
  ensureSession(sessionId);
  const runtime = getRuntime(sessionId);
  if (runtime.openStreamKind === "assistant") {
    breakStream(sessionId);
  }
  if (runtime.openStreamKind !== "thought") {
    const id = crypto.randomUUID();
    pushItem(sessionId, {
      kind: "thought",
      id,
      text: "",
      startedAt: Date.now(),
      finishedAt: null,
    });
    runtime.openStreamId = id;
    runtime.openStreamKind = "thought";
  }
  const id = runtime.openStreamId!;
  setState(
    "sessions",
    sessionId,
    "items",
    itemIndex(sessionId, id),
    produce((item) => {
      if (item.kind === "thought") {
        item.text += text;
      }
    }),
  );
  setState("sessions", sessionId, "activity", { type: "thinking" });
}

function upsertToolCall(
  sessionId: string,
  update: {
    toolCallId: string;
    title?: string | null;
    kind?: string | null;
    status?: string | null;
    locations?: { path: string; line?: number | null }[] | null;
    rawInput?: unknown;
    content?: ToolCallContent[] | null;
    _meta?: { [key: string]: unknown } | null;
  },
): void {
  ensureSession(sessionId);
  const runtime = getRuntime(sessionId);
  if (update.title === "update_todos") {
    runtime.hiddenToolCalls.add(update.toolCallId);
  }
  if (runtime.hiddenToolCalls.has(update.toolCallId)) {
    return;
  }
  // Background activity must not split a streaming parent reply or change its status.
  const subagent = update._meta?.["hoomanjs/subagent"] as
    SubagentSnapshot | undefined;
  if (subagent) {
    const index = itemIndex(sessionId, update.toolCallId);
    const status = update.status as ToolCallStatusUi;
    if (index < 0) {
      pushItem(sessionId, {
        kind: "tool",
        id: update.toolCallId,
        title: subagent.name,
        status,
        content: [],
        live: false,
        subagent,
      });
    } else {
      setState(
        "sessions",
        sessionId,
        "items",
        index,
        produce((item) => {
          if (item.kind === "tool") {
            item.subagent = subagent;
            item.status = status;
          }
        }),
      );
    }
    return;
  }
  breakStream(sessionId);
  const live =
    Boolean(update._meta?.["hoomanjs/live"]) ||
    // Keep tool cards expanded while a background job still owns this call.
    Boolean(
      state.sessions[sessionId]?.shellJobs.some(
        (j) => j.toolCallId === update.toolCallId,
      ),
    );
  const index = itemIndex(sessionId, update.toolCallId);
  if (index === -1) {
    pushItem(sessionId, {
      kind: "tool",
      id: update.toolCallId,
      title: update.title ?? "Tool",
      toolKind: update.kind ?? undefined,
      status: (update.status as ToolCallStatusUi) ?? "pending",
      locations: update.locations ?? undefined,
      rawInput: update.rawInput,
      content: update.content ?? [],
      live,
    });
    if (
      update.status &&
      update.status !== "completed" &&
      update.status !== "failed"
    ) {
      setState("sessions", sessionId, "activity", {
        type: "tool",
        title: update.title ?? "Tool",
      });
    }
    return;
  }
  setState(
    "sessions",
    sessionId,
    "items",
    index,
    produce((item) => {
      if (item.kind !== "tool") {
        return;
      }
      if (update.title) {
        item.title = update.title;
      }
      if (update.kind) {
        item.toolKind = update.kind;
      }
      if (update.status) {
        item.status = update.status as ToolCallStatusUi;
      }
      if (update.locations) item.locations = update.locations;
      if (update.rawInput !== undefined) {
        item.rawInput = update.rawInput;
      }
      if (update.content) {
        item.content = update.content;
      }
      item.live = live;
    }),
  );
  const current = state.sessions[sessionId]?.items[index];
  if (
    current?.kind === "tool" &&
    (update.status === "completed" || update.status === "failed")
  ) {
    setState("sessions", sessionId, "activity", { type: "idle" });
  } else if (current?.kind === "tool") {
    setState("sessions", sessionId, "activity", {
      type: "tool",
      title: current.title,
    });
  }
}

function upsertRetry(sessionId: string, retry: ModelRetryInfo | null): void {
  ensureSession(sessionId);
  const runtime = getRuntime(sessionId);
  if (!retry) {
    const id = runtime.retryItemId;
    if (id) {
      setState("sessions", sessionId, "items", (items) =>
        items.filter((item) => item.kind !== "retry" || item.id !== id),
      );
    }
    runtime.retryItemId = null;
    setState("sessions", sessionId, "retry", null);
    return;
  }
  const id = runtime.retryItemId ?? crypto.randomUUID();
  runtime.retryItemId = id;
  const nextItem: Extract<TranscriptItem, { kind: "retry" }> = {
    kind: "retry",
    id,
    retryInSeconds: retry.retryInSeconds,
    attempt: retry.nextAttempt,
    maxAttempts: retry.maxAttempts,
    error: retry.error,
    errorDetail: retry.errorDetail,
  };
  const index = itemIndex(sessionId, id);
  if (index === -1) {
    breakStream(sessionId);
    pushItem(sessionId, nextItem);
  } else {
    setState("sessions", sessionId, "items", index, nextItem);
  }
  setState("sessions", sessionId, "retry", retry);
}

function handleSessionUpdate(
  sessionId: string,
  update: SessionUpdatePayload,
): void {
  ensureSession(sessionId);
  switch (update.sessionUpdate) {
    case "session_info_update": {
      const goal = update._meta?.["hoomanjs/goal"] as GoalStatus | undefined;
      if (goal) setState("sessions", sessionId, "goal", goal);
      break;
    }
    case "user_message_chunk": {
      const part = userChunkToPart(update.content);
      if (part) {
        appendToUserMessage(sessionId, update.messageId ?? undefined, part);
        if (!state.sessions[sessionId]?.loadingSession)
          requestStickToBottom(sessionId);
      }
      break;
    }
    case "agent_message_chunk":
      // Background shell job lifecycle updates carry `_meta` only — the jobs
      // bar handles display; don't append noisy status lines to the transcript.
      if (update._meta?.["hoomanjs/shell_job"]) {
        break;
      }
      if (update.content?.type === "text") {
        appendAssistantText(
          sessionId,
          update.content.text,
          update.messageId ?? undefined,
        );
      }
      break;
    case "agent_thought_chunk":
      if (update.content?.type === "text") {
        appendThoughtText(sessionId, update.content.text);
      }
      break;
    case "tool_call":
    case "tool_call_update":
      upsertToolCall(sessionId, update);
      break;
    case "plan":
      setState("sessions", sessionId, "plan", update.entries ?? []);
      break;
    case "usage_update": {
      const tokens = update._meta?.["hoomanjs/tokens"] as
        TokenTotals | undefined;
      if (tokens) {
        setState("sessions", sessionId, "usage", tokens);
      }
      setState(
        "sessions",
        sessionId,
        "context",
        update.size > 0 ? { used: update.used, size: update.size } : null,
      );
      setState(
        "sessions",
        sessionId,
        "cost",
        update.cost
          ? { amount: update.cost.amount, currency: update.cost.currency }
          : null,
      );
      break;
    }
    case "available_commands_update":
      setState(
        "sessions",
        sessionId,
        "commands",
        update.availableCommands ?? [],
      );
      break;
    default:
      break;
  }
}

function showPermission(
  sessionId: string,
  msg: Extract<OutboundMessage, { type: "permission" }>,
): void {
  ensureSession(sessionId);
  const item: Extract<TranscriptItem, { kind: "permission" }> = {
    kind: "permission",
    id: msg.requestId,
    title: msg.title,
    detail: msg.detail,
    options: msg.options,
    question: msg.question,
    expiresAt: msg.expiresAt,
    resolvedNote: null,
  };
  if (msg.sideId) {
    if (state.sessions[sessionId]?.side.request === msg.sideId)
      setState("sessions", sessionId, "side", "permissions", (items) => [
        ...items,
        item,
      ]);
    return;
  }
  breakStream(sessionId);
  getRuntime(sessionId).pendingPermissions.add(msg.requestId);
  pushItem(sessionId, item);
}

function resolvePermission(
  sessionId: string,
  requestId: string,
  note?: string,
): void {
  ensureSession(sessionId);
  if (
    state.sessions[sessionId]?.side.permissions.some((p) => p.id === requestId)
  ) {
    setState("sessions", sessionId, "side", "permissions", (items) =>
      items.filter((p) => p.id !== requestId),
    );
    return;
  }
  getRuntime(sessionId).pendingPermissions.delete(requestId);
  const index = itemIndex(sessionId, requestId);
  if (index === -1) {
    return;
  }
  setState(
    "sessions",
    sessionId,
    "items",
    index,
    produce((item) => {
      if (item.kind === "permission") {
        item.resolvedNote = note ?? "Responded";
      }
    }),
  );
}

function clearChat(sessionId: string): void {
  dismissSuggestion(sessionId);
  ensureSession(sessionId);
  const current = state.sessions[sessionId];
  const runtime = getRuntime(sessionId);
  runtime.hiddenToolCalls.clear();
  runtime.openStreamId = null;
  runtime.assistantMessageId = undefined;
  runtime.openStreamKind = null;
  runtime.openUserMessageId = null;
  runtime.openUserItemId = null;
  runtime.pendingPermissions.clear();
  runtime.retryItemId = null;
  setState("sessions", sessionId, {
    ...createSessionState(),
    composerText: current.composerText,
    editDraft: current.editDraft,
    attachments: [...current.attachments],
  });
}

onHostMessage((msg) => {
  switch (msg.type) {
    case "state":
      ensureSession(msg.sessionId);
      setState(
        "sessions",
        msg.sessionId,
        produce((session) => {
          session.configOptions = msg.configOptions;
          session.commands = msg.commands;
          session.busy = msg.busy;
          session.stopping = msg.stopping;
          session.queue = msg.queue;
        }),
      );
      break;
    case "tabs": {
      const previous = state.activeSessionId;
      if (previous && previous !== msg.activeSessionId)
        dismissSuggestion(previous);
      const left = msg.tabs.find((tab) => tab.sessionId === previous);
      const discarded = state.tabs
        .filter(
          (tab) =>
            tab.unused &&
            !msg.tabs.some((next) => next.sessionId === tab.sessionId),
        )
        .map((tab) => tab.sessionId);
      setState("tabs", reconcile(msg.tabs, { key: "sessionId" }));
      setState("activeSessionId", msg.activeSessionId);
      for (const id of discarded) {
        runtimes.delete(id);
        for (const [placeholder, actual] of adoptedSessionIds)
          if (actual === id) adoptedSessionIds.delete(placeholder);
        setState(
          "sessions",
          produce((sessions) => {
            delete sessions[id];
          }),
        );
      }
      for (const tab of msg.tabs) {
        ensureSession(tab.sessionId);
        setState(
          "sessions",
          tab.sessionId,
          produce((session) => {
            session.busy = tab.busy;
            if (!tab.busy) {
              session.stopping = false;
            }
            session.loadingSession = tab.loading
              ? (session.loadingSession ?? tab.title ?? "Starting session")
              : null;
          }),
        );
      }
      // Keep unsent work available when switching tabs. A blank new chat
      // can use the normal close path, which also removes its history row.
      if (
        left?.unused &&
        previous &&
        msg.activeSessionId &&
        previous !== msg.activeSessionId
      ) {
        const session = state.sessions[previous];
        if (
          !session.side.open &&
          !session.side.request &&
          !session.side.exchanges.length &&
          !session.side.draft &&
          !session.composerText &&
          !session.attachments.length &&
          !session.busy
        ) {
          post({ type: "closeTab", sessionId: previous, ifUnused: true });
        }
      }
      break;
    }
    case "sessionAdopted": {
      const previous = state.sessions[msg.previousSessionId];
      const runtime = runtimes.get(msg.previousSessionId);
      adoptedSessionIds.set(msg.previousSessionId, msg.sessionId);
      ensureSession(msg.sessionId);
      if (previous) {
        setState(
          "sessions",
          msg.sessionId,
          "composerText",
          previous.composerText,
        );
        setState("sessions", msg.sessionId, "side", previous.side);
        setState("sessions", msg.sessionId, "editDraft", previous.editDraft);
        setState("sessions", msg.sessionId, "attachments", [
          ...previous.attachments,
        ]);
        setState(
          "sessions",
          produce((sessions) => {
            delete sessions[msg.previousSessionId];
          }),
        );
      }
      if (runtime) {
        runtimes.set(msg.sessionId, runtime);
        runtimes.delete(msg.previousSessionId);
      }
      setState(
        "tabs",
        produce((tabs) => {
          for (const tab of tabs) {
            if (tab.sessionId === msg.previousSessionId) {
              tab.sessionId = msg.sessionId;
            }
          }
        }),
      );
      if (state.activeSessionId === msg.previousSessionId) {
        setState("activeSessionId", msg.sessionId);
      }
      break;
    }
    case "route":
      setState("route", msg.route);
      break;
    case "onboardingStatus":
      setState("onboardingPhase", msg.phase);
      setState("onboardingMessage", msg.message ?? null);
      break;
    case "planState":
      setState("planView", msg.state);
      break;
    case "configEditorState":
      setState("configEditorView", reconcile(msg.state));
      break;
    case "mcpEditorState":
      // Changing scope must clear the previous file’s restriction and related paths.
      setState("mcpEditorView", reconcile(msg.state));
      break;
    case "skillsViewState":
      setState("skillsView", msg.state);
      break;
    case "configOptions":
      ensureSession(msg.sessionId);
      {
        const wasLoading = Boolean(
          state.sessions[msg.sessionId]?.loadingSession,
        );
        setState(
          "sessions",
          msg.sessionId,
          produce((session) => {
            session.configOptions = msg.configOptions;
            // Receiving config options means the session finished bootstrapping
            // (session/new or session/load resolved), so clear any lingering
            // loading overlay even if a sessionLoading:false / tabs update was
            // missed during the placeholder -> real session handoff.
            session.loadingSession = null;
          }),
        );
        if (wasLoading && msg.sessionId === state.activeSessionId) {
          requestStickToBottom();
        }
      }
      break;
    case "update":
      handleSessionUpdate(msg.sessionId, msg.update);
      break;
    case "sideDelta":
    case "sideResult": {
      const { sessionId, id } = msg;
      const side = state.sessions[sessionId]?.side;
      if (!side || side.request !== id) break;
      if (msg.type === "sideDelta") {
        setState("sessions", sessionId, "side", "pending", msg.delta);
      } else {
        setState("sessions", sessionId, "side", {
          request: undefined,
          pending: undefined,
          permissions: [],
          error: msg.error,
          ...(msg.exchanges ? { exchanges: msg.exchanges, loaded: true } : {}),
          ...(msg.error && side.pending?.question && !side.draft
            ? { draft: side.pending?.question }
            : {}),
        });
      }
      break;
    }
    case "voice":
      setState("voice", {
        active: msg.active,
        text: msg.text,
        screen: msg.screen,
        live: msg.live,
      });
      break;
    case "promptStart":
      dismissSuggestion(msg.sessionId);
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, {
        ...state.sessions[msg.sessionId],
        busy: true,
        stopping: false,
        goal: null,
        promptStartedAt: Date.now(),
        activity: { type: "thinking" },
      });
      requestStickToBottom(msg.sessionId);
      break;
    case "turnStarted":
      setTurnStarted(msg.sessionId, msg.messageId);
      break;
    case "suggestion": {
      const { sessionId, id, text } = msg;
      if (state.sessions[sessionId]?.suggestion?.id === id)
        setState(
          "sessions",
          sessionId,
          "suggestion",
          text ? { id, text } : undefined,
        );
      break;
    }
    case "promptEnd":
      ensureSession(msg.sessionId);
      breakStream(msg.sessionId);
      setState(
        "sessions",
        msg.sessionId,
        produce((session) => {
          session.busy = false;
          session.stopping = false;
          session.promptStartedAt = null;
          session.goal = null;
          session.activity = { type: "idle" };
          session.download = null;
          session.retry = null;
        }),
      );
      upsertRetry(msg.sessionId, null);
      requestStickToBottom(msg.sessionId);
      if (
        msg.suggestionId &&
        msg.sessionId === state.activeSessionId &&
        !getRuntime(msg.sessionId).pendingPermissions.size
      )
        setState("sessions", msg.sessionId, "suggestion", {
          id: msg.suggestionId,
          text: undefined,
        });
      break;
    case "download":
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, "download", msg.download);
      break;
    case "retry":
      upsertRetry(msg.sessionId, msg.retry);
      break;
    case "permission":
      if (msg.sideId) {
        showPermission(msg.sessionId, msg);
        break;
      }
      dismissSuggestion(msg.sessionId);
      setState("sessions", msg.sessionId, "viewingSubagent", undefined);
      showPermission(msg.sessionId, msg);
      requestStickToBottom(msg.sessionId);
      break;
    case "permissionResolved":
      resolvePermission(msg.sessionId, msg.requestId, msg.note);
      break;
    case "clear":
      clearChat(msg.sessionId);
      break;
    case "reverted":
      applyRevert(msg.sessionId, msg.messageId);
      break;
    case "edits":
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, "edits", msg.edits);
      break;
    case "queue":
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, "queue", msg.items);
      break;
    case "queueEditText":
      ensureSession(msg.sessionId);
      if (msg.attachments?.length) {
        setState("sessions", msg.sessionId, "attachments", (staged) => [
          ...staged,
          ...msg.attachments!,
        ]);
      }
      setState("sessions", msg.sessionId, "editDraft", msg.text);
      break;
    case "attachments":
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, "attachments", (staged) => [
        ...staged,
        ...msg.attachments,
      ]);
      break;
    case "sessions":
      setState(
        "persistedSessions",
        reconcile(msg.sessions, { key: "sessionId" }),
      );
      break;
    case "showSessions":
      setState("sessionsOpen", true);
      break;
    case "sessionLoading":
      ensureSession(msg.sessionId);
      setState(
        "sessions",
        msg.sessionId,
        "loadingSession",
        msg.loading ? (msg.title ?? "Loading session") : null,
      );
      // History replay finished — pin the viewport to the latest message.
      if (!msg.loading && msg.sessionId === state.activeSessionId) {
        requestStickToBottom();
      }
      break;
    case "shellJobs":
      ensureSession(msg.sessionId);
      setState("sessions", msg.sessionId, "shellJobs", msg.jobs);
      break;
    case "error":
      ensureSession(msg.sessionId);
      breakStream(msg.sessionId);
      pushItem(msg.sessionId, {
        kind: "error",
        id: crypto.randomUUID(),
        message: msg.message,
      });
      setState(
        "sessions",
        msg.sessionId,
        produce((session) => {
          session.busy = false;
          session.loadingSession = null;
          session.promptStartedAt = null;
          session.goal = null;
          session.activity = { type: "idle" };
          session.download = null;
          session.retry = null;
        }),
      );
      upsertRetry(msg.sessionId, null);
      requestStickToBottom(msg.sessionId);
      break;
    default:
      break;
  }
});

post({ type: "ready" });

export function toggleVoice(enabled = !state.voice.active, test = false) {
  const sessionId = activeSessionId();
  if (sessionId) post({ type: "voice", sessionId, enabled, test });
}
export function changeSide(
  patch: Partial<SessionUiState["side"]>,
  sessionId = activeSessionId(),
) {
  if (sessionId) setState("sessions", sessionId, "side", patch);
}
export function openSide(question = "") {
  const sessionId = activeSessionId();
  if (!sessionId) return;
  const side = sessionState().side;
  changeSide({ open: true });
  if (side.request) {
    if (question) changeSide({ draft: question });
    return;
  }
  if (!question && side.loaded) return;
  const id = crypto.randomUUID();
  changeSide({
    request: id,
    pending: question
      ? { question, answer: "", entries: [], startedAt: Date.now() }
      : undefined,
    error: undefined,
    ...(question ? { draft: "", review: undefined } : {}),
  });
  post({
    type: "side",
    action: question ? "ask" : "load",
    question,
    sessionId,
    id,
  });
}
export function cancelSide() {
  const sessionId = activeSessionId();
  const { request: id, pending, draft } = sessionState().side;
  if (!sessionId || !id) return;
  post({ type: "side", action: "cancel", sessionId, id });
  changeSide({
    request: undefined,
    pending: undefined,
    permissions: [],
    draft: draft || pending?.question || "",
  });
}
export function closeSide() {
  changeSide({ open: false, review: undefined });
  queueMicrotask(() =>
    document
      .querySelector<HTMLTextAreaElement>(".chat-composer textarea")
      ?.focus(),
  );
}
export function sendSide(text: string) {
  const sessionId = activeSessionId();
  if (!sessionId || !text.trim()) return;
  post({ type: "sideHandoff", sessionId, text: handoffText(text) });
  closeSide();
}
export function submitPrompt(): void {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return;
  }
  ensureSession(sessionId);
  const session = activeSession();
  const trimmed = session.composerText.trim();
  const voice = parseVoiceCommand(trimmed);
  if (voice) {
    setComposerText("");
    toggleVoice(
      voice === "toggle" ? undefined : voice !== "off",
      voice === "test",
    );
    return;
  }
  const attachments = session.attachments.map((attachment) => ({
    ...attachment,
  }));
  if (!trimmed && attachments.length === 0) {
    return;
  }
  if (!session.busy) {
    addUserMessage(sessionId, trimmed, attachments);
  }
  setState("sessions", sessionId, "composerText", "");
  setState("sessions", sessionId, "attachments", []);
  requestStickToBottom();
  post({ type: "prompt", sessionId, text: trimmed, attachments });
}

/**
 * Stamp the most recently pushed, not-yet-stamped user message in
 * `sessionId` with the agent-generated ACP `messageId` (MessageId RFD) for
 * the turn that just started, so it becomes revertable. Turns in this panel
 * run one at a time, so the last unstamped "user" item is always the one
 * `#prompt()` just echoed for this session.
 */
function setTurnStarted(sessionId: string, messageId: string): void {
  const items = state.sessions[sessionId]?.items ?? [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind === "user") {
      if (!item.messageId) {
        setState(
          "sessions",
          sessionId,
          "items",
          index,
          produce((draft) => {
            if (draft.kind === "user") {
              draft.messageId = messageId;
            }
          }),
        );
      }
      return;
    }
  }
}

export function cancelPrompt(): void {
  const sessionId = activeSessionId();
  const session = sessionId ? state.sessions[sessionId] : undefined;
  if (!sessionId || !session?.busy || session.stopping) {
    return;
  }
  setState("sessions", sessionId, "stopping", true);
  post({ type: "cancel", sessionId });
  markUnfinishedToolCallsCancelled(sessionId);
}

export function selectedSubagent(): SubagentSnapshot | undefined {
  const session = sessionState();
  if (!session.viewingSubagent) return;
  const item = session.items.find(
    (i) => i.kind === "tool" && i.subagent?.id === session.viewingSubagent,
  );
  return item?.kind === "tool" ? item.subagent : undefined;
}

export function viewSubagent(id?: string): void {
  const sessionId = activeSessionId();
  if (sessionId) setState("sessions", sessionId, "viewingSubagent", id);
}

export function stopSubagent(id: string): void {
  const sessionId = activeSessionId();
  if (sessionId) post({ type: "stopSubagent", sessionId, id });
}

export function stopShellJob(sessionId: string, jobId: string): void {
  // Optimistic loading state so the button disables immediately — don't wait
  // for the host → ACP round-trip before showing "stopping".
  const jobs = state.sessions[sessionId]?.shellJobs;
  if (jobs) {
    setState(
      "sessions",
      sessionId,
      "shellJobs",
      jobs.map((job) =>
        job.jobId === jobId
          ? { ...job, stopping: true, status: "stopping" }
          : job,
      ),
    );
  }
  post({ type: "stopShellJob", sessionId, jobId });
}

/**
 * ACP cancellation: the client SHOULD preemptively mark all non-finished tool
 * calls for the turn as cancelled as soon as it sends `session/cancel`, so the
 * transcript stops showing spinners while the agent winds down. Any late,
 * authoritative update from the agent (completed/failed) still wins, since the
 * spec asks clients to keep accepting tool-call updates after cancelling.
 */
function markUnfinishedToolCallsCancelled(sessionId: string): void {
  const items = state.sessions[sessionId]?.items ?? [];
  items.forEach((item, index) => {
    if (
      item.kind === "tool" &&
      (item.status === "pending" || item.status === "in_progress")
    ) {
      setState(
        "sessions",
        sessionId,
        "items",
        index,
        produce((draft) => {
          if (draft.kind === "tool") {
            draft.status = "cancelled";
            draft.live = false;
          }
        }),
      );
    }
  });
}

export function queueDeletePrompt(id: string): void {
  post({ type: "queueDelete", id });
}

export function queueSendNow(id: string): void {
  post({ type: "queueSendNow", id });
}

export function queueEditPrompt(id: string): void {
  post({ type: "queueEdit", id });
}

export function steerQueue(): void {
  post({ type: "steerQueue" });
}

export function clearEditDraft(): void {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return;
  }
  setState("sessions", sessionId, "editDraft", null);
}

export function dismissSuggestion(sessionId = activeSessionId()) {
  if (!sessionId) return;
  const current = state.sessions[sessionId]?.suggestion;
  if (!current) return;
  setState("sessions", sessionId, "suggestion", undefined);
  if (current.requested && !current.text)
    post({ type: "suggest", sessionId, id: current.id, cancel: true });
}

export function requestSuggestion(sessionId: string, id: string) {
  const offer = state.sessions[sessionId]?.suggestion;
  if (
    sessionId !== activeSessionId() ||
    offer?.id !== id ||
    offer.requested ||
    offer.text
  )
    return;
  setState("sessions", sessionId, "suggestion", "requested", true);
  post({ type: "suggest", sessionId, id });
}

export function setComposerText(text: string): void {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return;
  }
  setState("sessions", sessionId, "composerText", text);
}

/** Use the same focus and resize path as editing a queued message. */
export function prefillComposer(text: string): void {
  const sessionId = activeSessionId();
  if (!sessionId) return;
  const current = sessionState().composerText;
  setState(
    "sessions",
    sessionId,
    "editDraft",
    current ? current + "\n\n" + text : text,
  );
}

export function pickFiles(): void {
  const sessionId = activeSessionId();
  if (sessionId) {
    post({ type: "pickFiles", sessionId });
  }
}

export function resolveDropped(sessionId: string, uris: string[]): void {
  if (uris.length > 0) {
    post({ type: "resolveDropped", sessionId, uris });
  }
}

export function addDataAttachment(
  requestedSessionId: string,
  name: string,
  mimeType: string,
  base64: string,
): void {
  const sessionId = resolveSessionId(requestedSessionId);
  ensureSession(sessionId);
  const next: AttachmentInfo = {
    id: crypto.randomUUID(),
    name,
    kind: mimeType.startsWith("image/") ? "image" : "file",
    data: base64,
    mimeType,
  };
  setState("sessions", sessionId, "attachments", [
    ...(state.sessions[sessionId]?.attachments ?? []),
    next,
  ]);
}

export function removeAttachment(id: string): void {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return;
  }
  setState("sessions", sessionId, "attachments", (staged) =>
    staged.filter((attachment) => attachment.id !== id),
  );
}

export function openAttachment(attachment: AttachmentInfo): void {
  post({ type: "openAttachment", attachment: { ...attachment } });
}

export function openLink(href: string): void {
  post({ type: "openLink", href });
}

export function sendConfigEditorAction(
  action: import("../src/shared/settings").ConfigEditorAction,
): void {
  post({ type: "configEditorAction", action });
}

export function sendMcpEditorAction(
  action: import("../src/shared/settings").McpEditorAction,
): void {
  post({ type: "mcpEditorAction", action });
}

export function sendSkillsViewAction(
  action: import("../src/shared/settings").SkillsViewAction,
): void {
  post({ type: "skillsViewAction", action });
}

export function setConfigOption(
  configId: string,
  value: string | boolean,
  isBoolean = false,
): void {
  const sessionId = activeSessionId();
  if (sessionId) {
    dismissSuggestion(sessionId);
    post({
      type: "setConfigOption",
      sessionId,
      configId,
      value,
      boolean: isBoolean,
    });
  }
}

export function respondToPermission(
  requestId: string,
  optionId: string,
  optionName: string,
): void {
  const sessionId = activeSessionId();
  if (!sessionId) {
    return;
  }
  post({ type: "permissionResponse", requestId, optionId });
  resolvePermission(sessionId, requestId, `Responded: ${optionName}`);
}

export function editAction(
  action: "diff" | "keep" | "undo" | "keepAll" | "undoAll",
  path?: string,
  line?: number,
  oldText?: string | null,
  newText?: string,
): void {
  post({ type: "editAction", action, path, line, oldText, newText });
}

export function thoughtTokenEstimate(text: string): number {
  return estimateTokens(text);
}

export function openSessionsPanel(): void {
  setState("sessionsOpen", true);
  post({ type: "listSessions" });
}

export function closeSessionsPanel(): void {
  setState("sessionsOpen", false);
  post({ type: "sessionsClosed" });
}

export function openSessionRow(row: SessionRowInfo): void {
  closeSessionsPanel();
  if (state.tabs.some((tab) => tab.sessionId === row.sessionId)) {
    activateTab(row.sessionId);
    return;
  }
  post({
    type: "openSession",
    sessionId: row.sessionId,
    cwd: row.cwd,
    title: row.title,
  });
}

export function retrySession(): void {
  const tab = activeTab();
  if (tab?.loadError) post({ type: "retrySession", sessionId: tab.sessionId });
}

export function newChatFromPanel(): void {
  closeSessionsPanel();
  post({ type: "newChat" });
}

export function forkChatFromPanel(): void {
  post({ type: "forkChat" });
}

/**
 * Turn revert: ask the host to undo the file changes made from the
 * turn identified by `messageId` (the agent-generated ACP id, per the
 * MessageId RFD) onward. The host confirms via a native modal, and only if
 * confirmed echoes back a `reverted` message that {@link applyRevert} acts
 * on — so the transcript is left untouched if the user cancels.
 */
export function revertTurn(messageId: string): void {
  if (!activeSessionId()) {
    return;
  }
  post({ type: "revert", messageId });
}

/**
 * Apply a host-confirmed revert: trim the transcript back to (and including)
 * that turn's user message and restore its original text/attachments into
 * the composer so the user can edit and resend.
 */
function applyRevert(sessionId: string, messageId: string): void {
  const items = state.sessions[sessionId]?.items ?? [];
  const index = items.findIndex(
    (item) => item.kind === "user" && item.messageId === messageId,
  );
  const userItem = items[index];
  if (index === -1 || userItem?.kind !== "user") {
    return;
  }
  const text = userItem.text;
  const attachments = userItem.attachments ? [...userItem.attachments] : [];
  setState("sessions", sessionId, "items", (current) =>
    current.slice(0, index),
  );
  setState("sessions", sessionId, "composerText", text);
  if (attachments.length > 0) {
    setState("sessions", sessionId, "attachments", attachments);
  }
}

export function latestCompletedAssistantId(
  sessionId?: string | null,
): string | null {
  const target = sessionId ?? activeSessionId();
  if (!target) {
    return null;
  }
  const items = state.sessions[target]?.items ?? [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind === "assistant") {
      return item.id;
    }
  }
  return null;
}

/**
 * An assistant message is the "final response" of its turn when no other
 * assistant message follows it before the next user message. Returns the set of
 * such assistant ids so the transcript can surface fork/copy actions on the last
 * response of every turn, not just the most recent one.
 */
export function finalAssistantResponseIds(
  sessionId?: string | null,
): Set<string> {
  const target = sessionId ?? activeSessionId();
  const result = new Set<string>();
  if (!target) {
    return result;
  }
  const items = state.sessions[target]?.items ?? [];
  let seenAssistant: string | null = null;
  for (const item of items) {
    if (item.kind === "assistant") {
      seenAssistant = item.id;
    } else if (item.kind === "user") {
      if (seenAssistant) {
        result.add(seenAssistant);
      }
      seenAssistant = null;
    }
  }
  if (seenAssistant) {
    result.add(seenAssistant);
  }
  return result;
}

export function activateTab(sessionId: string): void {
  post({ type: "activateTab", sessionId });
}

export function closeTab(sessionId: string): void {
  post({ type: "closeTab", sessionId });
}
