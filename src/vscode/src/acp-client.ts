import * as cp from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable, Writable } from "node:stream";
import * as vscode from "vscode";
import {
  client as buildClientApp,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientConnection,
  type ClientContext,
  type InitializeResponse,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import { FsBackend } from "./fs-backend";
import { TerminalBackend } from "./terminal-backend";
import { PermissionPrompts } from "./permissions";
import { resolveHoomanLaunch } from "./cli-launch";
import type {
  ModelDownloadNotification,
  ModelRetryNotification,
} from "./shared/protocol";

/** `../package.json` relative to the compiled `out/acp-client.js`, i.e. this sub-package's manifest. */
const EXTENSION_VERSION = (require("../package.json") as { version: string })
  .version;

/** Prefer Simple Browser; fall back to the system browser. Live reload is SSE. */
async function openDesignPreview(
  url: string,
): Promise<{ url: string; via: string }> {
  try {
    await vscode.commands.executeCommand("simpleBrowser.show", url);
    return { url, via: "simpleBrowser" };
  } catch {
    try {
      await vscode.commands.executeCommand("simpleBrowser.api.open", url);
      return { url, via: "simpleBrowser.api" };
    } catch {
      await vscode.env.openExternal(vscode.Uri.parse(url));
      return { url, via: "openExternal" };
    }
  }
}

async function askSecret(question: string, signal: AbortSignal) {
  const answer = await vscode.window.showInputBox(
    { title: "Hooman secret input", prompt: question, password: true },
    cancellationTokenFromSignal(signal),
  );
  if (!answer || signal.aborted) return {};
  const dir = await mkdtemp(join(tmpdir(), "hooman-secret-"));
  const path = join(dir, "value");
  const cleanup = () =>
    rm(dir, { recursive: true, force: true }).catch(() => {});
  try {
    await writeFile(path, answer, { mode: 0o600, flag: "wx", signal });
    signal.throwIfAborted();
  } catch (error) {
    await cleanup();
    throw error;
  }
  setTimeout(() => void cleanup(), 10 * 60_000).unref();
  return { path };
}

/**
 * Owns the `hooman acp` child process and the ACP client-role connection to
 * it. There is a single agent process for the whole extension lifetime;
 * every VS Code chat session maps to one ACP session multiplexed over it.
 */
export class HoomanAcpClient implements vscode.Disposable {
  #process: cp.ChildProcessWithoutNullStreams | null = null;
  #connection: ClientConnection | null = null;
  #starting: Promise<ClientContext> | null = null;
  #agentInfo: InitializeResponse | null = null;

  readonly #onSessionUpdate = new vscode.EventEmitter<SessionNotification>();
  readonly onSessionUpdate = this.#onSessionUpdate.event;

  /** Custom `_hoomanjs/model_download` notifications (model weights download progress). */
  readonly #onModelDownload =
    new vscode.EventEmitter<ModelDownloadNotification>();
  readonly onModelDownload = this.#onModelDownload.event;

  /** Custom `_hoomanjs/model_retry` notifications (live retry countdown). */
  readonly #onModelRetry = new vscode.EventEmitter<ModelRetryNotification>();
  readonly onModelRetry = this.#onModelRetry.event;

  readonly #onDidDisconnect = new vscode.EventEmitter<string>();
  readonly onDidDisconnect = this.#onDidDisconnect.event;

  readonly fs = new FsBackend();
  readonly terminal: TerminalBackend;

  constructor(
    private readonly outputChannel: vscode.LogOutputChannel,
    private readonly permissions: PermissionPrompts,
  ) {
    this.terminal = new TerminalBackend(outputChannel);
  }

  get agentCapabilities(): InitializeResponse["agentCapabilities"] | undefined {
    return this.#agentInfo?.agentCapabilities;
  }

  /** Ensures the agent process + connection are up and returns the agent-side context to call `session/*` methods on. */
  async ensureStarted(): Promise<ClientContext> {
    if (this.#starting) {
      return this.#starting;
    }
    const starting = this.#start().catch((error) => {
      if (this.#starting === starting) this.#starting = null;
      throw error;
    });
    this.#starting = starting;
    return starting;
  }

  async #start(): Promise<ClientContext> {
    const localAlerts =
      !vscode.env.remoteName && vscode.env.uiKind === vscode.UIKind.Desktop;
    const { command, args, env, shell } = await resolveHoomanLaunch(
      localAlerts ? ["acp"] : ["acp", "--quiet"],
    );
    if (localAlerts && process.platform === "darwin") {
      env.HOOMAN_X_VSCODE_NOTIFICATION_APP = resolve(
        vscode.env.appRoot,
        "../../..",
      );
    }
    this.outputChannel.info(
      `Starting Hooman ACP agent: ${command} ${args.join(" ")}`,
    );
    const child = cp.spawn(command, args, {
      cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(),
      env,
      stdio: ["pipe", "pipe", "pipe"],
      shell,
    });
    this.#process = child;
    let startupStderr = "";
    let startupSettled = false;
    const startupFailure = new Promise<never>((_resolve, reject) => {
      child.once("error", (error) => {
        const message = `Hooman ACP agent failed to start: ${error.message}`;
        this.outputChannel.error(message);
        if (!startupSettled) {
          reject(new Error(message, { cause: error }));
        }
      });
      child.once("exit", (code, signal) => {
        if (!startupSettled) {
          const detail = startupStderr.trim();
          reject(
            new Error(
              `Hooman ACP agent exited before initialization (code=${code ?? "null"}, signal=${signal ?? "null"})${detail ? `: ${detail}` : ". Check the Hooman output for details."}`,
            ),
          );
        }
      });
    });
    child.stderr.on("data", (chunk: Buffer) => {
      startupStderr = `${startupStderr}${chunk.toString("utf8")}`.slice(-8_192);
      this.outputChannel.debug(
        `[hooman acp] ${chunk.toString("utf8").trimEnd()}`,
      );
    });
    const disconnect = (message: string) => {
      if (this.#process !== child) return;
      this.#process = null;
      this.#connection = null;
      this.#starting = null;
      this.#agentInfo = null;
      this.#onDidDisconnect.fire(message);
    };
    child.on("exit", (code, signal) => {
      const detail = `code=${code ?? "null"}, signal=${signal ?? "null"}`;
      this.outputChannel.info(`Hooman ACP agent exited (${detail})`);
      disconnect(`The Hooman agent process exited (${detail}).`);
    });

    const stream = ndJsonStream(
      Writable.toWeb(child.stdin) as unknown as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
    );

    const clientApp = buildClientApp({ name: "hoomanjs-vscode" })
      .onRequest(methods.client.session.requestPermission, (ctx) =>
        this.permissions.requestPermission(
          ctx.params.sessionId,
          ctx.params,
          cancellationTokenFromSignal(ctx.signal),
        ),
      )
      .onRequest(methods.client.fs.readTextFile, (ctx) =>
        this.fs.readTextFile(ctx.params),
      )
      .onRequest(methods.client.fs.writeTextFile, (ctx) =>
        this.fs.writeTextFile(ctx.params),
      )
      .onRequest(methods.client.terminal.create, (ctx) =>
        this.terminal.create(ctx.params),
      )
      .onRequest(methods.client.terminal.output, (ctx) =>
        this.terminal.output(ctx.params),
      )
      .onRequest(methods.client.terminal.release, async (ctx) => {
        await this.terminal.release(ctx.params);
      })
      .onRequest(methods.client.terminal.waitForExit, (ctx) =>
        this.terminal.waitForExit(ctx.params),
      )
      .onRequest(methods.client.terminal.kill, async (ctx) => {
        await this.terminal.kill(ctx.params);
      })
      .onRequest(
        "_hoomanjs/browser/open",
        (params) => params as { sessionId: string; url: string },
        async (ctx) => openDesignPreview(ctx.params.url),
      )
      .onRequest(
        "_hoomanjs/ask_secret",
        (params) => params as { question: string },
        (ctx) => askSecret(ctx.params.question, ctx.signal),
      )
      .onNotification(methods.client.session.update, (ctx) => {
        this.#onSessionUpdate.fire(ctx.params);
      })
      .onNotification(
        "_hoomanjs/model_download",
        (params) => params as ModelDownloadNotification,
        (ctx) => {
          this.#onModelDownload.fire(ctx.params);
        },
      )
      .onNotification(
        "_hoomanjs/model_retry",
        (params) => params as ModelRetryNotification,
        (ctx) => {
          this.#onModelRetry.fire(ctx.params);
        },
      );

    const connection = clientApp.connect(stream);
    this.#connection = connection;
    const agent = connection.agent;

    try {
      this.#agentInfo = await Promise.race([
        agent.request(methods.agent.initialize, {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
            terminal: true,
            _meta: { "hoomanjs/ask_secret": true },
          },
          clientInfo: { name: "hoomanjs-vscode", version: EXTENSION_VERSION },
        }),
        startupFailure,
      ]);
      connection.signal.throwIfAborted();
      connection.signal.addEventListener(
        "abort",
        () => {
          if (this.#process !== child) return;
          this.outputChannel.warn(
            `Hooman ACP connection closed (pid=${child.pid}): ${String(connection.signal.reason)}`,
          );
          disconnect(
            "The connection to the Hooman agent closed. Reopen the chat to resume it.",
          );
          if (
            child.exitCode === null &&
            child.signalCode === null &&
            !child.killed
          ) {
            child.kill();
          }
        },
        { once: true },
      );
      if (localAlerts) {
        const reportFocus = ({ focused }: vscode.WindowState) => {
          void agent
            .notify("_hoomanjs/window_focus", { focused })
            .catch((error) =>
              this.outputChannel.debug(`Window focus update failed: ${error}`),
            );
        };
        const listener = vscode.window.onDidChangeWindowState(reportFocus);
        child.once("exit", () => listener.dispose());
        reportFocus(vscode.window.state);
      }
      startupSettled = true;
    } catch (error) {
      startupSettled = true;
      if (!child.killed) {
        child.kill();
      }
      throw error;
    }
    this.outputChannel.info(
      `Hooman ACP agent ready: ${this.#agentInfo.agentInfo?.name ?? "hooman"} ${this.#agentInfo.agentInfo?.version ?? ""}`,
    );
    return agent;
  }

  dispose(): void {
    this.terminal.dispose();
    this.#onSessionUpdate.dispose();
    this.#onModelDownload.dispose();
    this.#onModelRetry.dispose();
    this.#onDidDisconnect.dispose();
    const child = this.#process;
    this.#process = null;
    this.#connection?.close();
    this.#connection = null;
    this.#starting = null;
    this.#agentInfo = null;
    if (child && !child.killed) child.kill();
  }
}

/** Bridges a `signal`-based cancellation to a `vscode.CancellationToken`. */
function cancellationTokenFromSignal(
  signal: AbortSignal,
): vscode.CancellationToken {
  const source = new vscode.CancellationTokenSource();
  if (signal.aborted) {
    source.cancel();
  } else {
    signal.addEventListener("abort", () => source.cancel(), { once: true });
  }
  return source.token;
}
