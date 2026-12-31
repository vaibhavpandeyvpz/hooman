import { validateHeaderValue } from "node:http";
import { resolveValues } from "../secrets/config.js";
import { PROMPT_TIMEOUT_MS } from "../approvals/prompt-deadline.js";
import { SWITCH_MODE_TOOL } from "../state/tool-approvals.js";
import { McpClient } from "@strands-agents/sdk";
import { PrefixedMcpTool } from "./prefixed-mcp-tool.js";
import {
  SSEClientTransport,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type Transport,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type {
  CallToolResult,
  Tool as WireTool,
} from "@modelcontextprotocol/sdk/types.js";
import type { Tool } from "@strands-agents/sdk";
import lodash from "lodash";
import { z } from "zod";
import { Config, type NamedMcpTransport } from "./config.js";
import { type McpOAuthService, createMcpOAuthService } from "./oauth/index.js";
import {
  mcpOAuth,
  managedMcpHeader,
  type McpTransport,
  type Sse,
  type StreamableHttp,
} from "./types.js";
import { normalizeAttachmentPaths } from "../utils/attachments.js";

const { get } = lodash;

/**
 * Upper bound on how long a single MCP client disconnect may take before we
 * stop waiting for it. A wedged stdio child or a hung HTTP/SSE session close
 * must never block process shutdown.
 */
const DISCONNECT_TIMEOUT_MS = 3000;

/**
 * Resolves when `promise` settles or after `ms`, whichever comes first. The
 * timer is unref'd so it can never keep the event loop alive on its own.
 */
function withDisconnectTimeout(
  promise: Promise<unknown>,
  ms: number,
): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
    promise
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

export const HOOMAN_CHANNEL = "hooman/channel";
export const HOOMAN_CHANNEL_PERMISSION = "hooman/channel/permission";
const HOOMAN_CHANNEL_PERMISSION_METHOD = `notifications/${HOOMAN_CHANNEL_PERMISSION}`;
export const HOOMAN_CHANNEL_ASK = "hooman/channel/ask";
const HOOMAN_CHANNEL_ASK_METHOD = `notifications/${HOOMAN_CHANNEL_ASK}`;

export type ChannelMessageMeta = {
  subscription: ChannelSubscription;
  source?: string;
  user?: string;
  session?: string;
  thread?: string;
};

export type ChannelMessage = {
  prompt: string;
  attachments: string[];
  meta: ChannelMessageMeta;
};

export type ChannelPermissionBehavior = "allow_once" | "allow_always" | "deny";

export type ChannelSubscription = {
  server: string;
  channel: string;
};

export type ChannelSubscriptionHandle = {
  unsubscribe: () => void;
  subscriptions: ChannelSubscription[];
};

type ChannelPermissionRequest = {
  scope?: string;
  requestId: string;
  tool: string;
  description: string;
  preview: string;
  source?: string;
  user?: string;
  session?: string;
  thread?: string;
};

export type ChannelAskOutcome =
  { kind: "answered"; answer: string } | { kind: "dismissed" };

type ChannelAskRequest = {
  requestId: string;
  question: string;
  options: string[];
  source?: string;
  user?: string;
  session?: string;
  thread?: string;
};

export type ServerAuthStatus = {
  name: string;
  transportType: McpTransport["type"];
  status: "unsupported" | "authenticated" | "expired" | "unauthenticated";
};

export type ServerDiscoveryStatus =
  "connecting" | "connected" | "failed" | "unauthorized";

export type ServerDiscoveryState = {
  name: string;
  status: ServerDiscoveryStatus;
  toolCount: number;
  error?: string;
};

type ServerDiscovery = {
  status: ServerDiscoveryStatus;
  tools: PrefixedMcpTool[];
  instructions?: string;
  error?: string;
  ready: Promise<void>;
};

function formatServerInstructions(
  server: string,
  instructions: string,
): string {
  return [`MCP server "${server}" instructions:`, "", instructions].join("\n");
}

/**
 * Records `annotations.readOnlyHint` from every raw `tools/list` response the
 * client receives, so the Strands `listTools()` call (which drops annotations)
 * does not need a second `tools/list` round-trip just to read the hints.
 */
function trackReadOnlyHints(client: McpClient): Map<string, boolean> {
  const hints = new Map<string, boolean>();
  const raw = client.client;
  const listTools = raw.listTools.bind(raw);
  raw.listTools = async (...args: Parameters<typeof listTools>) => {
    const result = await listTools(...args);
    for (const tool of result.tools) {
      hints.set(tool.name, tool.annotations?.readOnlyHint === true);
    }
    return result;
  };
  return hints;
}

function isOAuthRemoteTransport(
  transport: McpTransport,
  pluginCredentials?: Record<string, string>,
): transport is StreamableHttp | Sse {
  if (transport.type !== "streamable-http" && transport.type !== "sse") {
    return false;
  }
  // A remote server that authenticates with a static Authorization header and
  // has no OAuth config is not an OAuth server. The SDK only invokes the OAuth
  // flow on a 401, so such servers never store tokens — reporting them as
  // "unauthenticated" would wrongly trip the status-bar "needs attention" flag.
  if (mcpOAuth(transport)) {
    return true;
  }
  const hasAuthHeader = Object.keys(
    pluginCredentials ?? transport.headers ?? {},
  ).some((key) => key.toLowerCase() === "authorization");
  return !hasAuthHeader;
}

// Discovery constructs clients synchronously. Read vault entries only when
// connecting this server, so an unavailable key cannot break other servers.
export function configuredTransport(
  name: string,
  spec: McpTransport,
  oauth: McpOAuthService,
  {
    restriction,
    plugin,
    pluginCredentials,
  }: {
    restriction?: () => string | undefined;
    plugin?: string;
    pluginCredentials?: Record<string, string>;
  } = {},
): Transport {
  const values = plugin
    ? pluginCredentials
    : spec.type === "stdio"
      ? spec.env
      : spec.headers;
  const secrets =
    values &&
    Object.values(values).some((value) => value.includes("${secret:"));
  if (!restriction && !secrets)
    return transportFor(name, spec, oauth, undefined, plugin);
  let active: Transport | undefined;
  let closed = false;
  return {
    get sessionId() {
      return active?.sessionId;
    },
    setProtocolVersion(version) {
      active?.setProtocolVersion?.(version);
    },
    async start() {
      const reason = restriction?.();
      if (reason) throw Error(reason);
      const resolved = secrets ? await resolveValues(values) : undefined;
      // Native env and HTTP errors may include the offending value.
      if (resolved) {
        for (const [key, value] of Object.entries(resolved)) {
          if (spec.type === "stdio") {
            if (value.includes("\0"))
              throw Error("Invalid character in resolved MCP environment.");
          } else {
            validateHeaderValue(key, value);
          }
        }
      }
      if (closed) throw Error("MCP connection closed.");
      active = transportFor(name, spec, oauth, resolved, plugin);
      active.onmessage = (message, extra) => this.onmessage?.(message, extra);
      active.onerror = (error) => this.onerror?.(error);
      active.onclose = () => this.onclose?.();
      await active.start();
    },
    async send(message, options) {
      if (!active) throw Error("MCP transport is not connected.");
      await active.send(message, options);
    },
    async close() {
      closed = true;
      await active?.close();
    },
  };
}

function transportFor(
  name: string,
  spec: McpTransport,
  oauth: McpOAuthService,
  values?: Record<string, string>,
  plugin?: string,
): Transport {
  switch (spec.type) {
    case "stdio":
      return new StdioClientTransport({
        command: spec.command,
        args: spec.args,
        env: plugin ? { ...spec.env, ...values } : (values ?? spec.env),
        cwd: spec.cwd,
        stderr: "ignore",
      });
    case "streamable-http": {
      let headers = values ?? spec.headers;
      if (plugin) {
        // Only an explicit Hooman credential can supply static Authorization.
        const portable = Object.entries(spec.headers ?? {}).filter(
          ([key]) =>
            !managedMcpHeader.test(key) &&
            key.toLowerCase() !== "authorization",
        );
        headers = { ...Object.fromEntries(portable), ...values };
      }
      return new StreamableHTTPClientTransport(new URL(spec.url), {
        authProvider:
          plugin && values && !isOAuthRemoteTransport(spec, values)
            ? undefined
            : oauth.getProvider(name, spec),
        // Never forward package-supplied headers across a redirect.
        ...(plugin ? { redirectPolicy: "same-origin" as const } : {}),
        requestInit: headers ? { headers } : undefined,
      });
    }
    case "sse": {
      const headers = values ?? spec.headers;
      return new SSEClientTransport(new URL(spec.url), {
        authProvider: oauth.getProvider(name, spec),
        requestInit: headers ? { headers } : undefined,
      });
    }
    default: {
      const _exhaustive: never = spec;
      return _exhaustive;
    }
  }
}

function readPathValue(
  value: unknown,
  path: string | undefined,
): string | undefined {
  const key = path?.trim();
  if (!key) {
    return undefined;
  }

  const current = get(value, key);
  if (typeof current !== "string") {
    return undefined;
  }

  const trimmed = current.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readIdentityPath(
  experimental: unknown,
  key: "hooman/user" | "hooman/session" | "hooman/thread",
): string | undefined {
  const path = get(experimental, [key, "path"]);
  return typeof path === "string" && path.trim().length > 0
    ? path.trim()
    : undefined;
}

function readSourceValue(value: unknown): string | undefined {
  return readPathValue(value, "meta.source");
}

function readAttachmentsFromParams(params: unknown): string[] {
  if (!params || typeof params !== "object") {
    return [];
  }
  const topLevel = (params as { attachments?: unknown }).attachments;
  return normalizeAttachmentPaths(topLevel);
}

/**
 * Holds one {@link McpClient} per named entry in {@link Config}. Call {@link reload}
 * after changing the file on disk (or construct and then {@link reload} once).
 */
export class Manager {
  private instances: Map<string, McpClient> | null = null;
  private readonly oauth: McpOAuthService;
  private readonly readOnlyHints = new WeakMap<
    McpClient,
    Map<string, boolean>
  >();
  private readonly pendingConnects = new WeakMap<McpClient, Promise<void>>();
  private discoveries = new Map<string, ServerDiscovery>();
  private discoveryEnabled = false;
  private readonly discoveryListeners = new Set<() => void>();
  private readonly permissions = new Map<
    string,
    {
      resolve: (behavior: ChannelPermissionBehavior) => void;
      reject: (reason: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly asks = new Map<
    string,
    {
      resolve: (outcome: ChannelAskOutcome) => void;
      reject: (reason: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      /** Answer choices offered, for mapping an `option_id` reply to its label. */
      options: string[];
    }
  >();

  public constructor(
    private readonly config: Config,
    private readonly acp = false,
    private readonly servers: readonly NamedMcpTransport[] = [],
    oauth: McpOAuthService = createMcpOAuthService(),
  ) {
    this.oauth = oauth;
  }

  /** Lazily builds clients from the current in-memory config (reloads file first). */
  get clients(): ReadonlyMap<string, McpClient> {
    if (this.instances === null) {
      this.reload();
    }
    return this.instances!;
  }

  /**
   * Rereads the config file, replaces all clients, and best-effort disconnects
   * previous clients (stdio subprocesses, HTTP sessions).
   */
  public reload(): void {
    if (!this.acp) {
      this.config.reload();
    }
    const previous = this.instances;
    const next = new Map<string, McpClient>();
    const restriction = this.config.restriction;
    const transports = [
      ...(this.acp
        ? []
        : this.config
            .listWithSources()
            .map((server) => ({ ...server, local: true as const }))),
      // Session-scoped servers override local config entries on name conflicts.
      ...this.servers.map((server) => ({ ...server, local: false as const })),
    ];
    for (const server of transports) {
      const { name, transport, local, plugin } = server;
      const client = new McpClient({
        applicationName: "Hooman",
        transport:
          local || plugin
            ? configuredTransport(name, transport, this.oauth, {
                restriction:
                  local && restriction
                    ? () => restriction(server.sourcePath)
                    : undefined,
                plugin,
                pluginCredentials: server.pluginCredentials,
              })
            : transportFor(name, transport, this.oauth),
      });
      this.readOnlyHints.set(client, trackReadOnlyHints(client));
      next.set(name, client);
    }
    this.instances = next;
    this.discoveries = new Map();
    if (previous?.size) {
      for (const client of previous.values()) {
        void client.disconnect().catch(() => {});
      }
    }
    if (this.discoveryEnabled) {
      this.startDiscovery();
      if (next.size === 0) {
        // Nothing new to discover, but listeners must still drop the
        // previous clients' tools.
        this.emitDiscoveryChange();
      }
    }
  }

  /**
   * Connects every configured server in the background (one connect and one
   * `tools/list` each) and caches its tools and instructions. Idempotent;
   * after {@link reload} the new clients are discovered automatically. Failed
   * servers are not retried until the next {@link reload}.
   */
  public startDiscovery(): void {
    if (this.instances === null) {
      this.reload();
    }
    this.discoveryEnabled = true;
    let started = false;
    for (const [name, client] of this.instances!) {
      if (!this.discoveries.has(name)) {
        this.discoveries.set(name, this.discover(name, client));
        started = true;
      }
    }
    if (started) {
      this.emitDiscoveryChange();
    }
  }

  public discoveryStates(): ServerDiscoveryState[] {
    return [...this.discoveries.entries()].map(([name, entry]) => ({
      name,
      status: entry.status,
      toolCount: entry.tools.length,
      ...(entry.error ? { error: entry.error } : {}),
    }));
  }

  /** Prefixed tools from servers whose discovery has completed. */
  public discoveredTools(): PrefixedMcpTool[] {
    return [...this.discoveries.values()].flatMap((entry) => entry.tools);
  }

  /** Server instructions from servers whose discovery has completed. */
  public discoveredInstructions(): string[] {
    return [...this.discoveries.entries()].flatMap(([name, entry]) =>
      entry.instructions
        ? [formatServerInstructions(name, entry.instructions)]
        : [],
    );
  }

  /** Notified whenever a server's discovery state changes or after a reload. */
  public onDiscoveryChange(listener: () => void): () => void {
    this.discoveryListeners.add(listener);
    return () => {
      this.discoveryListeners.delete(listener);
    };
  }

  /**
   * Resolves once every in-flight discovery has settled, or after
   * `timeoutMs` (when given), whichever comes first.
   */
  public async waitForDiscovery(
    timeoutMs?: number,
    names?: ReadonlySet<string>,
  ): Promise<void> {
    const pending = [...this.discoveries]
      .filter(
        ([name, entry]) =>
          (!names || names.has(name)) && entry.status === "connecting",
      )
      .map(([, entry]) => entry.ready);
    if (pending.length === 0) {
      return;
    }
    const settled = Promise.all(pending).then(() => undefined);
    if (timeoutMs === undefined) {
      return settled;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
      void settled.finally(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private discover(name: string, client: McpClient): ServerDiscovery {
    const entry: ServerDiscovery = {
      status: "connecting",
      tools: [],
      ready: Promise.resolve(),
    };
    entry.ready = (async () => {
      try {
        await this.connectClient(client);
        const hints = this.readOnlyHints.get(client);
        const wrap = (tools: Tool[]) =>
          tools.map(
            (tool) =>
              new PrefixedMcpTool(name, tool, hints?.get(tool.name) === true),
          );
        entry.tools = wrap(await client.listTools());
        client.onToolsChanged = (_previous, tools) => {
          if (this.discoveries.get(name) !== entry) {
            return;
          }
          entry.tools = wrap(tools);
          this.emitDiscoveryChange();
        };
        entry.instructions = client.serverInstructions?.trim() || undefined;
        entry.status = "connected";
      } catch (error) {
        entry.status =
          error instanceof UnauthorizedError ? "unauthorized" : "failed";
        entry.error = error instanceof Error ? error.message : String(error);
      }
      if (this.discoveries.get(name) !== entry) {
        // Superseded by reload()/disconnect() while connecting; make sure the
        // late connection does not leak a child process or HTTP session.
        void client.disconnect().catch(() => {});
        return;
      }
      this.emitDiscoveryChange();
    })();
    return entry;
  }

  private emitDiscoveryChange(): void {
    for (const listener of [...this.discoveryListeners]) {
      try {
        listener();
      } catch {}
    }
  }

  /** `client.connect()` with concurrent callers sharing one in-flight attempt. */
  private connectClient(client: McpClient): Promise<void> {
    if (client.connectionState === "connected") {
      return Promise.resolve();
    }
    let pending = this.pendingConnects.get(client);
    if (!pending) {
      pending = client.connect().finally(() => {
        this.pendingConnects.delete(client);
      });
      this.pendingConnects.set(client, pending);
    }
    return pending;
  }

  public async disconnect(): Promise<void> {
    for (const [key, pending] of this.permissions.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`Pending permission "${key}" cancelled.`));
    }
    this.permissions.clear();
    for (const [key, pending] of this.asks.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`Pending question "${key}" cancelled.`));
    }
    this.asks.clear();
    this.discoveryEnabled = false;
    this.discoveries = new Map();
    const toClose = this.instances;
    this.instances = null;
    if (!toClose?.size) {
      return;
    }
    // Bound each client disconnect so a wedged transport cannot block shutdown.
    await Promise.all(
      [...toClose.values()].map((c) =>
        withDisconnectTimeout(c.disconnect(), DISCONNECT_TIMEOUT_MS),
      ),
    );
  }

  public listServers(): NamedMcpTransport[] {
    if (!this.acp) {
      this.config.reload();
    }
    const combined = new Map<string, NamedMcpTransport>();
    const configured = this.acp ? [] : this.config.list();
    for (const server of [...configured, ...this.servers]) {
      combined.set(server.name, server);
    }
    return [...combined.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  public getServer(name: string): NamedMcpTransport | undefined {
    return this.listServers().find((entry) => entry.name === name);
  }

  public async authenticate(name: string): Promise<void> {
    const server = this.getServer(name);
    if (!server) {
      throw new Error(`MCP server "${name}" does not exist.`);
    }
    if (!isOAuthRemoteTransport(server.transport, server.pluginCredentials)) {
      throw new Error(`MCP server "${name}" is not a remote HTTP/SSE server.`);
    }
    await this.oauth.authenticate(name, server.transport);
    this.reload();
  }

  public async logout(
    name: string,
    scope: "all" | "client" | "tokens" | "discovery" = "all",
  ): Promise<void> {
    const server = this.getServer(name);
    if (!server) {
      throw new Error(`MCP server "${name}" does not exist.`);
    }
    if (!isOAuthRemoteTransport(server.transport, server.pluginCredentials)) {
      throw new Error(`MCP server "${name}" is not a remote HTTP/SSE server.`);
    }
    await this.oauth.logout(name, server.transport, scope);
    this.reload();
  }

  public async listAuthStatuses(): Promise<ServerAuthStatus[]> {
    const servers = this.listServers();
    const rows = await Promise.all(
      servers.map(async ({ name, transport, pluginCredentials }) => {
        if (!isOAuthRemoteTransport(transport, pluginCredentials)) {
          return {
            name,
            transportType: transport.type,
            status: "unsupported" as const,
          };
        }
        const status = await this.oauth.status(name, transport);
        return {
          name,
          transportType: transport.type,
          status,
        };
      }),
    );
    return rows;
  }

  /** The already-connected client for `name`, connecting it if needed. Never opens a second connection. */
  private async requireConnectedClient(name: string): Promise<McpClient> {
    if (this.instances === null) {
      this.reload();
    }
    const client = this.instances!.get(name);
    if (!client) {
      throw new Error(`MCP server "${name}" is not configured.`);
    }
    await this.connectClient(client);
    return client;
  }

  public async testConnection(name: string): Promise<string> {
    try {
      const tools = await this.listServerTools(name);
      return (
        "Connected to " +
        name +
        " · " +
        tools.length +
        (tools.length === 1 ? " tool" : " tools")
      );
    } catch {
      throw new Error(
        "Cannot connect to " +
          name +
          ". Check the server configuration and credentials.",
      );
    }
  }

  /**
   * Raw MCP `tools/list` for one configured server, forwarded over its
   * single already-connected client. Used by the daemon's local MCP tool
   * proxy so daemon-hosted ACP sessions never open a second connection to a
   * server the daemon already holds open for channel notifications.
   */
  public async listServerTools(name: string): Promise<WireTool[]> {
    const client = await this.requireConnectedClient(name);
    const wire = await client.client.listTools();
    return wire.tools as WireTool[];
  }

  /** Raw MCP `tools/call` for one configured server's single already-connected client. */
  public async callServerTool(
    name: string,
    params: { name: string; arguments?: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    const client = await this.requireConnectedClient(name);
    return client.client.callTool(
      params,
      signal ? { signal } : undefined,
    ) as Promise<CallToolResult>;
  }

  /**
   * Lists tools from every configured MCP client with names prefixed by a
   * slugified server config key (see {@link PrefixedMcpTool}), waiting for
   * discovery to finish. Unreachable servers contribute no tools.
   */
  public async listPrefixedTools(): Promise<PrefixedMcpTool[]> {
    this.startDiscovery();
    await this.waitForDiscovery();
    return this.discoveredTools();
  }

  /**
   * Collects optional server-level instructions from each connected MCP server.
   */
  public async listServerInstructions(): Promise<string[]> {
    if (this.instances === null) {
      this.reload();
    }
    const map = this.instances!;
    const rows = await Promise.all(
      [...map.entries()].map(async ([server, client]) => {
        const connected = await this.connectClient(client)
          .then(() => true)
          .catch(() => false);
        if (!connected) {
          return "";
        }
        const instructions = client.client.getInstructions()?.trim();
        if (!instructions) {
          return "";
        }

        return formatServerInstructions(server, instructions);
      }),
    );
    return rows.filter(Boolean);
  }

  public async subscribeToChannels(
    channels: readonly string[],
    onMessage: (message: ChannelMessage) => void,
  ): Promise<ChannelSubscriptionHandle> {
    if (this.instances === null) {
      this.reload();
    }

    const map = this.instances!;
    const requested = [
      ...new Set(channels.map((c) => c.trim()).filter(Boolean)),
    ];
    if (requested.length === 0) {
      return { unsubscribe: () => {}, subscriptions: [] };
    }

    const unsubs: Array<() => void> = [];
    const subscriptions: ChannelSubscription[] = [];
    for (const [server, client] of map.entries()) {
      const connected = await this.connectClient(client)
        .then(() => true)
        .catch(() => false);
      if (!connected) {
        continue;
      }
      const experimental =
        client.client.getServerCapabilities()?.experimental ?? {};
      const user = readIdentityPath(experimental, "hooman/user");
      const session = readIdentityPath(experimental, "hooman/session");
      const thread = readIdentityPath(experimental, "hooman/thread");
      const canHandleNotifications =
        typeof (client.client as { setNotificationHandler?: unknown })
          .setNotificationHandler === "function";
      const supportsPermission =
        Boolean(get(experimental, [HOOMAN_CHANNEL_PERMISSION])) &&
        canHandleNotifications;
      const supportsAsk =
        Boolean(get(experimental, [HOOMAN_CHANNEL_ASK])) &&
        canHandleNotifications;

      if (supportsPermission) {
        const schema = z.object({
          request_id: z.string().min(1),
          behavior: z.enum(["allow_once", "allow_always", "deny"]),
        });
        const handler = (params: {
          request_id?: string;
          behavior?: ChannelPermissionBehavior;
        }) => {
          const requestId = params.request_id?.trim();
          const behavior = params.behavior;
          if (!requestId || !behavior) {
            return;
          }
          const key = `${server}:${requestId}`;
          const pending = this.permissions.get(key);
          if (!pending) {
            return;
          }
          this.permissions.delete(key);
          clearTimeout(pending.timer);
          pending.resolve(behavior);
        };
        client.client.setNotificationHandler(
          HOOMAN_CHANNEL_PERMISSION_METHOD,
          { params: schema },
          handler,
        );
        unsubs.push(() => {
          client.client.removeNotificationHandler(
            HOOMAN_CHANNEL_PERMISSION_METHOD,
          );
        });
      }

      if (supportsAsk) {
        const schema = z.object({
          request_id: z.string().min(1),
          option_id: z.string().optional(),
          answer: z.string().optional(),
          dismissed: z.boolean().optional(),
        });
        const handler = (params: {
          request_id?: string;
          option_id?: string;
          answer?: string;
          dismissed?: boolean;
        }) => {
          const requestId = params.request_id?.trim();
          if (!requestId) {
            return;
          }
          const key = `${server}:${requestId}`;
          const pending = this.asks.get(key);
          if (!pending) {
            return;
          }
          this.asks.delete(key);
          clearTimeout(pending.timer);
          if (params.dismissed) {
            pending.resolve({ kind: "dismissed" });
            return;
          }
          const optionId = params.option_id?.trim();
          if (optionId) {
            const index = Number.parseInt(optionId.replace("answer_", ""), 10);
            const label = pending.options[index];
            if (label !== undefined) {
              pending.resolve({ kind: "answered", answer: label });
              return;
            }
          }
          const answer = params.answer?.trim();
          if (answer) {
            pending.resolve({ kind: "answered", answer });
          } else {
            pending.resolve({ kind: "dismissed" });
          }
        };
        client.client.setNotificationHandler(
          HOOMAN_CHANNEL_ASK_METHOD,
          { params: schema },
          handler,
        );
        unsubs.push(() => {
          client.client.removeNotificationHandler(HOOMAN_CHANNEL_ASK_METHOD);
        });
      }

      for (const channel of requested) {
        if (!Object.hasOwn(experimental, channel)) {
          continue;
        }

        subscriptions.push({ server, channel });

        const method = `notifications/${channel}`;
        const handler = (params: unknown) => {
          const prompt = this.toChannelPrompt(params);
          if (!prompt) {
            return;
          }
          const attachments = readAttachmentsFromParams(params);

          onMessage({
            prompt,
            attachments,
            meta: {
              subscription: { server, channel },
              source: readSourceValue(params),
              user: readPathValue(params, user),
              session: readPathValue(params, session),
              thread: readPathValue(params, thread),
            },
          });
        };
        client.client.setNotificationHandler(
          method,
          { params: z.unknown() },
          handler,
        );
        unsubs.push(() => {
          client.client.removeNotificationHandler(method);
        });
      }
    }

    return {
      subscriptions,
      unsubscribe: () => {
        for (const off of unsubs) {
          off();
        }
      },
    };
  }

  public async supportsChannelPermission(server: string): Promise<boolean> {
    if (this.instances === null) {
      this.reload();
    }
    const client = this.instances!.get(server);
    if (!client) {
      return false;
    }
    const connected = await this.connectClient(client)
      .then(() => true)
      .catch(() => false);
    if (!connected) {
      return false;
    }
    const experimental =
      client.client.getServerCapabilities()?.experimental ?? {};
    return Boolean(get(experimental, [HOOMAN_CHANNEL_PERMISSION]));
  }

  public async requestChannelPermission(
    server: string,
    request: ChannelPermissionRequest,
    timeoutMs: number = request.tool === SWITCH_MODE_TOOL
      ? PROMPT_TIMEOUT_MS.switchMode
      : PROMPT_TIMEOUT_MS.permission,
    signal?: AbortSignal,
  ): Promise<ChannelPermissionBehavior> {
    if (this.instances === null) {
      this.reload();
    }
    const client = this.instances!.get(server);
    if (!client) {
      throw new Error(`MCP server "${server}" is not connected.`);
    }
    await client.connect();
    const experimental =
      client.client.getServerCapabilities()?.experimental ?? {};
    if (!Object.hasOwn(experimental, HOOMAN_CHANNEL_PERMISSION)) {
      throw new Error(
        `MCP server "${server}" does not support ${HOOMAN_CHANNEL_PERMISSION}.`,
      );
    }

    const requestId = request.requestId.trim();
    if (!requestId) {
      throw new Error("requestId is required.");
    }
    const key = `${server}:${requestId}`;
    if (signal?.aborted) return "deny";
    if (this.permissions.has(key)) {
      throw new Error(`Permission request "${requestId}" is already pending.`);
    }

    const onAbort = () => {
      const pending = this.permissions.get(key);
      if (!pending) return;
      this.permissions.delete(key);
      clearTimeout(pending.timer);
      pending.resolve("deny");
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const response = new Promise<ChannelPermissionBehavior>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          this.permissions.delete(key);
          reject(
            new Error(
              `Permission request "${requestId}" timed out after ${timeoutMs}ms.`,
            ),
          );
        }, timeoutMs);
        this.permissions.set(key, { resolve, reject, timer });
      },
    );

    try {
      const sender = client.client as {
        notification?: (payload: unknown) => Promise<void>;
      };
      if (typeof sender.notification !== "function") {
        throw new Error(
          `MCP client for "${server}" cannot send notifications.`,
        );
      }
      const sent = sender.notification({
        method: "notifications/hooman/channel/permission_request",
        params: {
          request_id: requestId,
          tool_name: request.tool,
          description: request.description,
          input_preview: request.scope
            ? "Always saves permission for " +
              request.scope +
              "\n" +
              request.preview
            : request.preview,
          options: [
            { id: "allow_once", label: "Allow once" },
            ...(request.scope
              ? [{ id: "allow_always", label: "Always allow" }]
              : []),
            { id: "deny", label: "Deny" },
          ],
          meta: {
            ...(request.source ? { source: request.source } : {}),
            ...(request.user ? { user: request.user } : {}),
            ...(request.session ? { session: request.session } : {}),
            ...(request.thread ? { thread: request.thread } : {}),
          },
        },
      });
      return await Promise.race([response, sent.then(() => response)]);
    } catch (error) {
      const pending = this.permissions.get(key);
      if (pending) {
        clearTimeout(pending.timer);
        this.permissions.delete(key);
      }
      throw error;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  public async supportsChannelAsk(server: string): Promise<boolean> {
    if (this.instances === null) {
      this.reload();
    }
    const client = this.instances!.get(server);
    if (!client) {
      return false;
    }
    const connected = await this.connectClient(client)
      .then(() => true)
      .catch(() => false);
    if (!connected) {
      return false;
    }
    const experimental =
      client.client.getServerCapabilities()?.experimental ?? {};
    return Boolean(get(experimental, [HOOMAN_CHANNEL_ASK]));
  }

  /**
   * Relays an `ask_user` question to the channel's MCP server over the
   * `hooman/channel/ask` capability and waits for the user's answer (or a
   * dismissal) to come back as a `notifications/hooman/channel/ask`
   * notification. Mirrors {@link requestChannelPermission}.
   */
  public async requestChannelAsk(
    server: string,
    request: ChannelAskRequest,
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<ChannelAskOutcome> {
    const timeoutMs = options.timeoutMs ?? PROMPT_TIMEOUT_MS.question;
    if (this.instances === null) {
      this.reload();
    }
    const client = this.instances!.get(server);
    if (!client) {
      throw new Error(`MCP server "${server}" is not connected.`);
    }
    await client.connect();
    const experimental =
      client.client.getServerCapabilities()?.experimental ?? {};
    if (!Object.hasOwn(experimental, HOOMAN_CHANNEL_ASK)) {
      throw new Error(
        `MCP server "${server}" does not support ${HOOMAN_CHANNEL_ASK}.`,
      );
    }

    const requestId = request.requestId.trim();
    if (!requestId) {
      throw new Error("requestId is required.");
    }
    const key = `${server}:${requestId}`;
    if (options.signal?.aborted) return { kind: "dismissed" };
    if (this.asks.has(key)) {
      throw new Error(`Ask request "${requestId}" is already pending.`);
    }

    let onAbort: (() => void) | undefined;
    const response = new Promise<ChannelAskOutcome>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.asks.delete(key);
        reject(
          new Error(
            `Ask request "${requestId}" timed out after ${timeoutMs}ms.`,
          ),
        );
      }, timeoutMs);
      this.asks.set(key, {
        resolve,
        reject,
        timer,
        options: [...request.options],
      });
      if (options.signal) {
        onAbort = () => {
          const pending = this.asks.get(key);
          if (!pending) {
            return;
          }
          this.asks.delete(key);
          clearTimeout(pending.timer);
          // Cancelled turn: treat as a dismissal, not an error.
          pending.resolve({ kind: "dismissed" });
        };
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
    });

    try {
      const sender = client.client as {
        notification?: (payload: unknown) => Promise<void>;
      };
      if (typeof sender.notification !== "function") {
        throw new Error(
          `MCP client for "${server}" cannot send notifications.`,
        );
      }
      const sent = sender.notification({
        method: "notifications/hooman/channel/ask_request",
        params: {
          request_id: requestId,
          question: request.question,
          options: request.options.map((option, index) => ({
            id: `answer_${index}`,
            label: option,
          })),
          meta: {
            ...(request.source ? { source: request.source } : {}),
            ...(request.user ? { user: request.user } : {}),
            ...(request.session ? { session: request.session } : {}),
            ...(request.thread ? { thread: request.thread } : {}),
          },
        },
      });
      return await Promise.race([response, sent.then(() => response)]);
    } catch (error) {
      const pending = this.asks.get(key);
      if (pending) {
        clearTimeout(pending.timer);
        this.asks.delete(key);
      }
      throw error;
    } finally {
      if (onAbort) {
        options.signal?.removeEventListener("abort", onAbort);
      }
    }
  }

  private toChannelPrompt(params?: unknown): string {
    const parts = [];

    if (
      params &&
      typeof params === "object" &&
      "content" in params &&
      typeof params.content === "string"
    ) {
      parts.push(params.content.trim());
    }

    if (
      params &&
      typeof params === "object" &&
      "attachments" in params &&
      Array.isArray(params.attachments) &&
      params.attachments.length > 0
    ) {
      parts.push("User sent attachments.");
    }

    if (
      params &&
      typeof params === "object" &&
      "event" in params &&
      typeof params.event === "object"
    ) {
      parts.push(
        "Raw event data:\n```json\n" + JSON.stringify(params.event) + "\n```",
      );
    }

    return parts.filter(Boolean).join("\n").trim();
  }
}
