import type { PromptResponse } from "@agentclientprotocol/sdk";
import type {
  PromptContentBlock,
  SessionConfigOption,
  SessionNotification,
} from "../shared/session-types.js";
import type { AcpProcessSupervisor } from "./process-supervisor.js";

type QueueEntry = {
  prompt: PromptContentBlock[];
  resolve: (result?: PromptResponse) => void;
  reject: (error: Error) => void;
};

/**
 * Per-project session bookkeeping on top of one `AcpProcessSupervisor`:
 * session creation, per-session prompt serialization (ACP requires a single
 * in-flight `session/prompt` per session), and notification fan-out.
 */
export class SessionCoordinator {
  #supervisor: AcpProcessSupervisor;
  #queues = new Map<string, QueueEntry[]>();
  #busy = new Set<string>();
  #initialCommands = new Map<string, SessionNotification>();
  #listeners = new Map<
    string,
    Set<(notification: SessionNotification) => void>
  >();

  constructor(supervisor: AcpProcessSupervisor) {
    this.#supervisor = supervisor;
    supervisor.on("notification", (method: string, params: unknown) => {
      if (method !== "session/update") return;
      const notification = params as SessionNotification;
      if (
        notification.update.sessionUpdate === "available_commands_update" &&
        !this.#listeners.has(notification.sessionId)
      )
        this.#initialCommands.set(notification.sessionId, notification);
      for (const listener of this.#listeners.get(notification.sessionId) ??
        []) {
        listener(notification);
      }
    });
  }

  onSessionUpdate(
    sessionId: string,
    listener: (notification: SessionNotification) => void,
  ): () => void {
    const set = this.#listeners.get(sessionId) ?? new Set();
    set.add(listener);
    this.#listeners.set(sessionId, set);
    const initial = this.#initialCommands.get(sessionId);
    if (initial) {
      listener(initial);
      this.#initialCommands.delete(sessionId);
    }
    return () => set.delete(listener);
  }

  async createSession(
    cwd: string,
  ): Promise<{ sessionId: string; configOptions?: SessionConfigOption[] }> {
    return this.#supervisor.request("session/new", { cwd, mcpServers: [] });
  }

  /**
   * `session/load` returns the session's initial config options too — same
   * shape as `session/new`. `cwd` and `mcpServers` are required by the ACP
   * schema even though this project only ever loads a session for its own
   * (already-known) cwd.
   */
  async loadSession(
    cwd: string,
    sessionId: string,
  ): Promise<{ configOptions?: SessionConfigOption[] }> {
    return this.#supervisor.request("session/load", {
      sessionId,
      cwd,
      mcpServers: [],
    });
  }

  /** Serializes prompts per session; concurrent calls for the same session queue in order. */
  prompt(
    sessionId: string,
    prompt: PromptContentBlock[],
  ): Promise<PromptResponse | undefined> {
    return new Promise<PromptResponse | undefined>((resolve, reject) => {
      const queue = this.#queues.get(sessionId) ?? [];
      queue.push({ prompt, resolve, reject });
      this.#queues.set(sessionId, queue);
      void this.#drain(sessionId);
    });
  }

  async #drain(sessionId: string): Promise<void> {
    if (this.#busy.has(sessionId)) return;
    const queue = this.#queues.get(sessionId);
    const next = queue?.shift();
    if (!next) return;
    this.#busy.add(sessionId);
    try {
      const response = await this.#supervisor.request<PromptResponse>(
        "session/prompt",
        {
          sessionId,
          prompt: next.prompt,
          _meta: { "hoomanjs/prompt_suggestions": true },
        },
      );
      next.resolve(response);
    } catch (error) {
      next.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.#busy.delete(sessionId);
      void this.#drain(sessionId);
    }
  }

  #clearQueue(sessionId: string) {
    const queue = this.#queues.get(sessionId);
    this.#queues.delete(sessionId);
    for (const entry of queue ?? []) entry.resolve();
  }

  async stopSubagent(
    sessionId: string,
    id: string,
  ): Promise<{ stopped: boolean }> {
    return this.#supervisor.request("_hoomanjs/stop_subagent", {
      sessionId,
      id,
    });
  }

  async cancel(sessionId: string): Promise<void> {
    this.#clearQueue(sessionId);
    this.#supervisor.notify("session/cancel", { sessionId });
  }

  /** Custom `_hoomanjs/stop_shell_job`: kill a background shell job by id. */
  async stopShellJob(
    sessionId: string,
    jobId: string,
  ): Promise<{ stopped: boolean }> {
    return this.#supervisor.request("_hoomanjs/stop_shell_job", {
      sessionId,
      jobId,
    });
  }

  /**
   * `SetSessionConfigOptionRequest` is a discriminated union: boolean options
   * require an explicit `type: "boolean"` alongside a real boolean `value`;
   * every other (select) option sends its value as a plain string, with no
   * `type` field at all.
   */
  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string | boolean,
  ): Promise<{ configOptions: SessionConfigOption[] }> {
    return this.#supervisor.request(
      "session/set_config_option",
      typeof value === "boolean"
        ? { sessionId, configId, type: "boolean", value }
        : { sessionId, configId, value },
    );
  }

  async listSessions(cwd: string): Promise<{
    sessions: Array<{ sessionId: string; title?: string; updatedAt: string }>;
  }> {
    const sessions: Array<{
      sessionId: string;
      title?: string;
      updatedAt: string;
    }> = [];
    let cursor: string | undefined;
    do {
      const page = await this.#supervisor.request<{
        sessions: typeof sessions;
        nextCursor?: string;
      }>("session/list", { cwd, cursor });
      sessions.push(...page.sessions);
      cursor = page.nextCursor;
    } while (cursor);
    return { sessions };
  }

  async closeSession(sessionId: string): Promise<void> {
    this.#clearQueue(sessionId);
    this.#listeners.delete(sessionId);
    await this.#supervisor.request("session/close", { sessionId });
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.#clearQueue(sessionId);
    this.#listeners.delete(sessionId);
    await this.#supervisor.request("session/delete", { sessionId });
  }
}
