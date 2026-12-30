import { createHash } from "node:crypto";
import type { Storage } from "@strands-agents/sdk/storage";
import {
  AfterInvocationEvent,
  BeforeInvocationEvent,
  Message,
  contentBlockFromData,
  type LocalAgent,
  type MessageData,
  type Plugin,
  type Snapshot,
  type SnapshotLocation,
  type SnapshotStorage,
  type SystemPrompt,
  type SystemPromptData,
} from "@strands-agents/sdk";
import type { JSONValue } from "@strands-agents/sdk";

const DEFAULT_SESSION_ID = "default-session";
const DEFAULT_APP_STATE_KEY = "sessionId";
const DEFAULT_SCOPE_ID = "agent";
const SNAPSHOT_SCHEMA_VERSION = "1.0";
// `FileStorage` (and any backend that follows its convention) validates ids
// against `[a-z0-9_-]+`, so coerce anything else (e.g. `919599960600@c.us`).
const UNSAFE_CHARS = /[^a-z0-9_-]+/g;
const RUNTIME_OWNED_KEYS = ["userId", "origin"] as const;

export type LazySessionManagerConfig = {
  /** Pluggable snapshot backend (e.g. `FileStorage`). */
  storage: SnapshotStorage;
  /** Fallback session id when `appState` does not provide one. Defaults to `"default-session"`. */
  defaultSessionId?: string;
  /** `appState` key used to derive the active session id. Defaults to `"sessionId"`. */
  appStateKey?: string;
  /** Scope id passed through to the storage backend. Defaults to `"agent"`. */
  scopeId?: string;
};

/**
 * Short-term memory plugin that resolves the active session id at invocation
 * time from `agent.appState` instead of binding it once at construction.
 *
 * Designed for long-lived agents that fan out to many independent
 * conversations (e.g. a daemon routing notifications from multiple chat
 * channels). Persistence is delegated to a `SnapshotStorage` so any backend
 * (filesystem, S3, custom) works.
 */
export class LazySessionManager implements Plugin {
  private readonly storage: SnapshotStorage;
  private readonly defaultSessionId: string;
  private readonly appStateKey: string;
  private readonly scopeId: string;
  private activeSessionId: string;
  private archiveBackend?: Storage;
  private initialState: Record<string, JSONValue> = {};

  constructor(config: LazySessionManagerConfig) {
    this.storage = config.storage;
    this.defaultSessionId = sanitize(
      config.defaultSessionId ?? DEFAULT_SESSION_ID,
    );
    this.activeSessionId = this.defaultSessionId;
    this.appStateKey = config.appStateKey ?? DEFAULT_APP_STATE_KEY;
    this.scopeId = sanitize(config.scopeId ?? DEFAULT_SCOPE_ID);
  }

  get name(): string {
    return "hooman:lazy-session-manager";
  }

  initAgent(agent: LocalAgent): void {
    this.initialState = structuredClone(agent.appState.getAll());
    agent.addHook(BeforeInvocationEvent, async (event) => {
      await this.restore(event.agent);
    });
    agent.addHook(AfterInvocationEvent, async (event) => {
      await this.save(event.agent);
    });
  }

  /**
   * Strands chooses context/<session>/ once, at agent initialization. Translate
   * just that component for each invocation, keeping the agent scope and keys.
   * list() must return keys in the SDK's original namespace as well.
   */
  archiveStorage(storage: Storage): Storage {
    this.archiveBackend = storage;
    const route = (key: string) => {
      const prefix = /^context\/[^/]+\//.exec(key)?.[0];
      if (!prefix)
        throw new Error("Expected a session-scoped Strands archive key");
      const root = `context/${this.activeSessionId}/`;
      return { key: root + key.slice(prefix.length), prefix, root };
    };
    return {
      read: (key) => storage.read(route(key).key),
      write: (key, data) => storage.write(route(key).key, data),
      delete: (key) => storage.delete(route(key).key),
      list: async (query) => {
        const { key, prefix, root } = route(query);
        return (await storage.list(key)).map(
          (entry) => prefix + entry.slice(root.length),
        );
      },
    };
  }

  /** Removes the persisted history for the given session, if present. */
  async deleteSession(sessionId: string): Promise<void> {
    const id = sanitize(sessionId);
    const legacy = legacyId(sessionId);
    if (legacy && legacy !== id) {
      const snapshot = await this.storage.loadSnapshot({
        location: { ...this.location(), sessionId: legacy },
      });
      if (storedId(snapshot, this.appStateKey) === sessionId.trim()) {
        await this.storage.deleteSession({ sessionId: legacy });
      }
    }
    await this.storage.deleteSession({ sessionId: id });
    const archive = this.archiveBackend;
    if (archive) {
      for (const key of await archive.list(`context/${id}/`))
        await archive.delete(key);
    }
  }

  private location(): SnapshotLocation {
    return {
      sessionId: this.activeSessionId,
      scope: "agent",
      scopeId: this.scopeId,
    };
  }

  getSessionId(agent: LocalAgent): string {
    const raw = agent.appState.get(this.appStateKey);
    const candidate = typeof raw === "string" ? raw.trim() : "";
    return candidate.length > 0 ? sanitize(candidate) : this.defaultSessionId;
  }

  private async restore(agent: LocalAgent): Promise<void> {
    this.activeSessionId = this.getSessionId(agent);
    const runtimeState = this.captureRuntimeState(agent);
    const location = this.location();
    let snapshot = await this.storage.loadSnapshot({ location });
    // Older snapshots used a lossy filename. Only adopt one if its saved
    // channel id matches exactly, then save to the unambiguous location.
    const raw = runtimeState.get(this.appStateKey);
    if (typeof raw === "string" && raw.trim()) {
      const previous = legacyId(raw);
      if (!snapshot && previous !== location.sessionId) {
        const legacy = await this.storage.loadSnapshot({
          location: { ...location, sessionId: previous },
        });
        if (storedId(legacy, this.appStateKey) === raw.trim())
          snapshot = legacy;
      }
      const saved = storedId(snapshot, this.appStateKey);
      if (saved && saved !== raw.trim()) snapshot = null;
    }
    agent.messages.length = 0;
    if (!snapshot) {
      agent.appState.clear();
      for (const [key, value] of Object.entries(
        structuredClone(this.initialState),
      ))
        agent.appState.set(key, value);
      this.restoreRuntimeState(agent, runtimeState);
      return;
    }
    loadSnapshot(agent, snapshot);
    this.restoreRuntimeState(agent, runtimeState);
  }

  private async save(agent: LocalAgent): Promise<void> {
    const snapshot = takeSnapshot(agent);
    await this.storage.saveSnapshot({
      location: this.location(),
      snapshotId: "latest",
      isLatest: true,
      snapshot,
    });
  }

  private captureRuntimeState(agent: LocalAgent): Map<string, unknown> {
    const state = new Map<string, unknown>();
    const keys = [this.appStateKey, ...RUNTIME_OWNED_KEYS];
    for (const key of keys) {
      state.set(key, agent.appState.get(key));
    }
    return state;
  }

  private restoreRuntimeState(
    agent: LocalAgent,
    runtimeState: Map<string, unknown>,
  ): void {
    for (const [key, value] of runtimeState.entries()) {
      if (value === undefined) {
        agent.appState.delete(key);
        continue;
      }
      agent.appState.set(key, value);
    }
  }
}

function storedId(snapshot: Snapshot | null, key: string) {
  const state = snapshot?.data.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) return;
  const id = (state as Record<string, unknown>)[key];
  return typeof id === "string" ? id.trim() : undefined;
}

function legacyId(value: string) {
  return value.trim().toLowerCase().replace(UNSAFE_CHARS, "_");
}

function sanitize(value: string): string {
  const id = value.trim();
  if (!id) return DEFAULT_SESSION_ID;
  const normalized = legacyId(id);
  if (normalized === id) return id;
  // Distinct channel ids can normalize to the same file name.
  return `${normalized}-${createHash("sha256").update(id).digest("hex").slice(0, 16)}`;
}

function takeSnapshot(agent: LocalAgent): Snapshot {
  const state =
    (agent.appState.getAll() as Record<string, JSONValue> | undefined) ?? {};
  const persistedState = { ...state };

  const data: Record<string, JSONValue> = {
    messages: agent.messages.map((message) =>
      message.toJSON(),
    ) as unknown as JSONValue,
    state: persistedState as JSONValue,
    ...(agent.contextManager?.archiveIsDurable && {
      archive: { location: "external" },
    }),
    systemPrompt:
      agent.systemPrompt !== undefined
        ? (systemPromptToData(agent.systemPrompt) as JSONValue)
        : null,
  };

  return {
    scope: "agent",
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    data,
    appData: {},
  };
}

function loadSnapshot(agent: LocalAgent, snapshot: Snapshot): void {
  if (snapshot.scope !== "agent") {
    throw new Error(`Expected snapshot scope 'agent', got '${snapshot.scope}'`);
  }
  if (snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported snapshot schema version: ${snapshot.schemaVersion}. Current version: ${SNAPSHOT_SCHEMA_VERSION}`,
    );
  }

  if ("messages" in snapshot.data) {
    const messages = snapshot.data.messages;
    agent.messages.length = 0;
    for (const msgData of messages as unknown as MessageData[]) {
      agent.messages.push(Message.fromJSON(msgData));
    }
  }

  if ("state" in snapshot.data) {
    const state = snapshot.data.state;
    const nextState =
      state && typeof state === "object" && !Array.isArray(state)
        ? (state as Record<string, JSONValue>)
        : {};
    agent.appState.clear();
    for (const [key, value] of Object.entries(nextState)) {
      agent.appState.set(key, value);
    }
  }

  if ("systemPrompt" in snapshot.data) {
    const systemPrompt = snapshot.data.systemPrompt;
    if (systemPrompt !== null) {
      agent.systemPrompt = systemPromptFromData(
        systemPrompt as SystemPromptData,
      );
    } else {
      delete agent.systemPrompt;
    }
  }
}

function systemPromptToData(prompt: SystemPrompt): SystemPromptData {
  if (typeof prompt === "string") {
    return prompt;
  }
  return prompt.map((block) => block.toJSON()) as SystemPromptData;
}

function systemPromptFromData(data: SystemPromptData): SystemPrompt {
  if (typeof data === "string") {
    return data;
  }
  return data.map((block) => contentBlockFromData(block)) as SystemPrompt;
}
