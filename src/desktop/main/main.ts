import {
  projectTrust,
  setProjectTrust,
} from "../../core/utils/project-registry.js";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { stat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { execFile } from "node:child_process";
import {
  existingFileReferences,
  resolveMarkdownLink,
} from "../../vscode/src/markdown-link.js";
import { performVaultAction } from "../../vscode/src/vault-actions.js";
import {
  ensureTextFile,
  homeInstructionsPath,
} from "../../vscode/src/settings-document.js";
import { settingsDocument } from "./settings.js";
import { promptContentBlockSchema } from "../shared/ipc-contract.js";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  clipboard,
  Menu,
  nativeImage,
} from "electron";
import type { AcpLaunchSpec } from "../acp-client/index.js";
import {
  browserAction,
  closeBrowser,
  closeBrowsers,
  showPreview,
} from "./browser.js";
import { terminalAction, closeTerminals } from "./terminal.js";
import { notifyChat, dismissAlert } from "./notifications.js";
import { PendingEdits } from "./pending-edits.js";
import { ProjectRegistry } from "./project-registry.js";
import { ManagementClient } from "./management-client.js";
import { getDefaultCwd, setLastProject } from "./last-project.js";
import {
  setupRequest,
  browserRequest,
  terminalRequest,
  cancelRequest,
  openProjectRequest,
  projectOnlyRequest,
  projectSessionRequest,
  promptRequest,
  setConfigOptionRequest,
  skillsDeleteRequest,
  skillsInstallRequest,
  skillsSearchRequest,
  stopShellJobRequest,
  stopSubagentRequest,
  resolveEditRequest,
} from "../shared/ipc-contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

// Use the compiled checkout during development, including after packaging.
function launchSpec(subcommand: string, cwd: string): AcpLaunchSpec {
  const runtime = path.join(process.resourcesPath, "runtime");
  const command = app.isPackaged
    ? path.join(runtime, process.platform === "win32" ? "node.exe" : "node")
    : (process.env.HOOMAN_DESKTOP_NODE ?? "node");
  const cli = path.join(
    app.isPackaged ? path.join(runtime, "app") : REPO_ROOT,
    "dist",
    "cli.js",
  );
  const env = { ...process.env };
  for (const key of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "ELECTRON_RUN_AS_NODE",
    "HOOMAN_X_VSCODE",
    "HOOMAN_X_DAEMON",
    "HOOMAN_DESKTOP_NODE",
  ])
    delete env[key];
  env.HOOMAN_X_DESKTOP = "true";
  if (app.isPackaged) {
    const key =
      process.platform === "win32"
        ? (Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH")
        : "PATH";
    env[key] = [runtime, env[key]].filter(Boolean).join(path.delimiter);
  }
  return { command, args: [cli, subcommand], cwd, env };
}

// Windows can create an Electron shortcut when a development build sends a
// notification. Keep it separate from the installed Hooman taskbar group.
const windowsAppId = app.isPackaged
  ? "com.vaibhavpandey.hooman.desktop"
  : "com.vaibhavpandey.hooman.desktop.dev";
if (process.platform === "win32") app.setAppUserModelId(windowsAppId);

let mainWindow: BrowserWindow | null = null;
const pendingPermissions = new Map<string, (optionId: string) => void>();
const activePrompts = new Set<string>();
const pendingEdits = new Map<string, PendingEdits>();
const sessionUnsubscribers = new Map<string, () => void>();

// Secrets travel only over the request-specific reply channel, never as chat
// updates, generic actions, or permission option IDs.
const pendingSecrets = new Map<
  string,
  { key: string; finish: (answer?: string) => void }
>();
function requestSecret(
  projectId: string,
  sessionId: string,
  question: string,
  signal: AbortSignal,
): Promise<{ answer?: string }> {
  const key = projectId + ":" + sessionId;
  const window = mainWindow;
  if (!window || signal.aborted || !sessionUnsubscribers.has(key))
    return Promise.resolve({});
  return new Promise((resolve) => {
    const requestId = randomUUID();
    const finish = (answer?: string) => {
      if (!pendingSecrets.delete(requestId)) return;
      signal.removeEventListener("abort", cancel);
      dismissAlert(requestId);
      resolve(answer && !signal.aborted ? { answer } : {});
      if (!window.isDestroyed())
        window.webContents.send("hooman:permission-cancel", requestId);
    };
    const cancel = () => finish();
    pendingSecrets.set(requestId, { key, finish });
    signal.addEventListener("abort", cancel, { once: true });
    window.webContents.send("hooman:secret-request", {
      projectId,
      sessionId,
      requestId,
      question,
    });
    notifyChat(window, projectId, sessionId, "input", requestId);
  });
}
const registry = new ProjectRegistry(
  (cwd) => launchSpec("acp", cwd),
  (projectId, params, signal) => {
    return new Promise<string>((resolve, reject) => {
      const requestId = randomUUID();
      const cancel = () => {
        dismissAlert(requestId);
        pendingPermissions.delete(requestId);
        mainWindow?.webContents.send("hooman:permission-cancel", requestId);
        reject(new Error("Permission request cancelled"));
      };
      signal.addEventListener("abort", cancel, { once: true });
      pendingPermissions.set(requestId, (optionId) => {
        dismissAlert(requestId);
        signal.removeEventListener("abort", cancel);
        if (params.options.some((option) => option.optionId === optionId))
          resolve(optionId);
        else reject(new Error("Unknown permission option"));
      });
      mainWindow?.webContents.send("hooman:permission-request", {
        requestId,
        projectId,
        ...params,
      });
      notifyChat(
        mainWindow,
        projectId,
        params.sessionId,
        params._meta?.["hoomanjs/ask_user"] === true ? "input" : "approval",
        requestId,
      );
    });
  },
  requestSecret,
  async (projectId, sessionId, url) => {
    const key = projectId + ":" + sessionId;
    if (!mainWindow || !sessionUnsubscribers.has(key))
      throw Error("Cannot open a preview for a closed chat.");
    await showPreview(mainWindow, key, url);
  },
);

/** One global management process (config/MCP/skills are home-scoped, not per-project). */
const management = new ManagementClient(launchSpec("management", homedir()));

function subscribeIfNeeded(projectId: string, sessionId: string): void {
  const key = `${projectId}:${sessionId}`;
  if (sessionUnsubscribers.has(key)) return;
  const edits = new PendingEdits();
  const unsubscribe = registry.subscribe(
    projectId,
    sessionId,
    (notification) => {
      const { update } = notification;
      if (
        update.sessionUpdate === "user_message_chunk" &&
        update.messageId &&
        !update._meta?.["hoomanjs/steered"] &&
        activePrompts.has(key)
      )
        edits.begin(update.messageId);
      if (activePrompts.has(key)) edits.track(update);
      mainWindow?.webContents.send("hooman:acp-notification", {
        projectId,
        method: "session/update",
        params: notification,
      });
    },
  );
  pendingEdits.set(key, edits);
  sessionUnsubscribers.set(key, () => {
    dismissAlert(key);
    for (const pending of pendingSecrets.values())
      if (pending.key === key) pending.finish();
    if (mainWindow) closeBrowser(mainWindow, key);
    pendingEdits.delete(key);
    unsubscribe();
  });
}

function createWindow(): void {
  const icon = nativeImage.createFromPath(path.join(__dirname, "icon.png"));
  // Packaged macOS apps use the high-resolution ICNS in the application bundle.
  if (!app.isPackaged) app.dock?.setIcon(icon);
  mainWindow = new BrowserWindow({
    icon,
    width: 1200,
    height: 800,
    minWidth: 740,
    minHeight: 540,
    autoHideMenuBar: true,
    backgroundColor: "#16191e",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (process.platform === "win32") {
    mainWindow.setAppDetails({
      appId: windowsAppId,
      appIconPath: app.isPackaged
        ? process.execPath
        : path.join(app.getAppPath(), "build", "icon.ico"),
      relaunchCommand: app.isPackaged
        ? `"${process.execPath}"`
        : `"${process.execPath}" "${app.getAppPath()}"`,
      relaunchDisplayName: app.isPackaged ? "Hooman" : "Hooman (development)",
    });
  }
  mainWindow.on("focus", () => registry.focus(true));
  mainWindow.on("blur", () => registry.focus(false));
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  const window = mainWindow;
  const resetPanes = () => {
    closeTerminals();
    closeBrowsers(window);
  };
  window.on("close", resetPanes);
  window.webContents.on("render-process-gone", resetPanes);
  window.webContents.on(
    "did-start-navigation",
    ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) resetPanes();
    },
  );
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  const devServerUrl = process.env["HOOMAN_DESKTOP_DEV_SERVER_URL"];
  if (!app.isPackaged && devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
  }

  // Model output can contain links; never open a new BrowserWindow or
  // navigate the app itself to them — hand https/http off to the OS browser
  // and deny everything else (plan §6: "disable or limit creation of new
  // windows"; "allow external HTTPS links only after URL parsing").
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault();
  });
}

function isSafeExternalUrl(url: string): boolean {
  try {
    return ["https:", "http:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

const connected = new WeakSet<object>();
app.whenReady().then(() => {
  createWindow();
  registerActions();

  ipcMain.handle("hooman:terminal", (event, raw) => {
    const host = mainWindow?.webContents;
    if (!host || event.sender !== host || event.senderFrame !== host.mainFrame)
      throw Error("Invalid terminal sender.");
    const request = terminalRequest.parse(raw);
    const project = registry.get(request.projectId);
    if (!project) {
      if (request.type === "start") throw Error("This project is closed.");
      return;
    }
    terminalAction(request, project.cwd, (message) => {
      if (!host.isDestroyed()) host.send("hooman:terminal-event", message);
    });
  });
  ipcMain.handle("hooman:browser", (event, raw) => {
    if (
      !mainWindow ||
      event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame
    )
      throw Error("Invalid browser sender.");
    const request = browserRequest.parse(raw);
    const key = request.projectId + ":" + request.sessionId;
    if (!sessionUnsubscribers.has(key)) return;
    return browserAction(mainWindow, key, request);
  });

  ipcMain.handle("hooman:setup-status", () => management.setupStatus());

  ipcMain.handle("hooman:setup", (_event, raw) =>
    management.setup(setupRequest.parse(raw)),
  );

  ipcMain.handle("hooman:skills-search", async (_event, rawRequest) => {
    const { query } = skillsSearchRequest.parse(rawRequest);
    return management.searchSkills(query);
  });

  ipcMain.handle("hooman:skills-install", async (_event, rawRequest) => {
    const { source } = skillsInstallRequest.parse(rawRequest);
    return management.installSkill(source);
  });

  ipcMain.handle("hooman:skills-delete", async (_event, rawRequest) => {
    const { folder } = skillsDeleteRequest.parse(rawRequest);
    return management.deleteSkill(folder);
  });

  ipcMain.handle("hooman:get-default-cwd", async () => ({
    cwd: await getDefaultCwd(),
  }));

  ipcMain.handle("hooman:choose-project", async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("hooman:open-project", async (_event, rawRequest) => {
    const { cwd } = openProjectRequest.parse(rawRequest);
    const project = await registry.openProject(cwd);
    if (!connected.has(project.supervisor)) {
      connected.add(project.supervisor);
      project.supervisor.on(
        "notification",
        (method: string, params: unknown) => {
          if (
            [
              "_hoomanjs/side_delta",
              "_hoomanjs/voice",
              "_hoomanjs/model_download",
              "_hoomanjs/model_retry",
            ].includes(method)
          )
            mainWindow?.webContents.send("hooman:extra", method, params);
        },
      );
      registry.focus(mainWindow?.isFocused() ?? false);
    }
    void setLastProject(project.cwd);
    return { projectId: project.id, cwd: project.cwd };
  });

  ipcMain.handle("hooman:close-project", async (_event, rawRequest) => {
    const { projectId } = projectOnlyRequest.parse(rawRequest);
    const prefix = `${projectId}:`;
    for (const key of [...sessionUnsubscribers.keys()]) {
      if (!key.startsWith(prefix)) continue;
      sessionUnsubscribers.get(key)?.();
      sessionUnsubscribers.delete(key);
    }
    closeTerminals(projectId);
    registry.closeProject(projectId);
  });

  ipcMain.handle("hooman:list-sessions", async (_event, rawRequest) => {
    const { projectId } = projectOnlyRequest.parse(rawRequest);
    return registry.listSessions(projectId);
  });

  ipcMain.handle("hooman:new-session", async (_event, rawRequest) => {
    const { projectId } = projectOnlyRequest.parse(rawRequest);
    const project = registry.get(projectId);
    if (!project) throw Error("This project is closed.");
    await askProjectTrust(project.cwd);
    const { sessionId, configOptions } = await registry.newSession(projectId);
    subscribeIfNeeded(projectId, sessionId);
    return { sessionId, configOptions: configOptions ?? [] };
  });

  ipcMain.handle("hooman:open-session", async (_event, rawRequest) => {
    const { projectId, sessionId } = projectSessionRequest.parse(rawRequest);
    // Subscribe before `session/load` resolves: the agent replays the
    // session's conversation history as `session/update` notifications
    // *during* that request, ahead of its response, so subscribing
    // afterwards silently drops the whole history replay.
    subscribeIfNeeded(projectId, sessionId);
    const { configOptions } = await registry.loadSession(projectId, sessionId);
    return { configOptions: configOptions ?? [] };
  });

  ipcMain.handle("hooman:close-session", async (_event, rawRequest) => {
    const { projectId, sessionId } = projectSessionRequest.parse(rawRequest);
    sessionUnsubscribers.get(`${projectId}:${sessionId}`)?.();
    sessionUnsubscribers.delete(`${projectId}:${sessionId}`);
    await registry.closeSession(projectId, sessionId);
  });

  ipcMain.handle("hooman:delete-session", async (_event, rawRequest) => {
    const { projectId, sessionId } = projectSessionRequest.parse(rawRequest);
    sessionUnsubscribers.get(`${projectId}:${sessionId}`)?.();
    sessionUnsubscribers.delete(`${projectId}:${sessionId}`);
    await registry.deleteSession(projectId, sessionId);
  });

  ipcMain.handle("hooman:prompt", async (_event, rawRequest) => {
    const { projectId, sessionId, prompt } = promptRequest.parse(rawRequest);
    const key = projectId + ":" + sessionId;
    dismissAlert(key);
    activePrompts.add(key);
    try {
      const result = await registry.prompt(projectId, sessionId, prompt);
      if (result?.stopReason === "end_turn" && sessionUnsubscribers.has(key))
        notifyChat(mainWindow, projectId, sessionId, "complete");
      const id = result?._meta?.["hoomanjs/suggestion_id"];
      return typeof id === "string" ? id : undefined;
    } finally {
      activePrompts.delete(key);
    }
  });

  ipcMain.handle("hooman:cancel", async (_event, rawRequest) => {
    const { projectId, sessionId } = cancelRequest.parse(rawRequest);
    await registry.cancel(projectId, sessionId);
  });

  ipcMain.handle("hooman:stop-subagent", async (_event, rawRequest) => {
    const { projectId, sessionId, id } = stopSubagentRequest.parse(rawRequest);
    return registry.stopSubagent(projectId, sessionId, id);
  });

  ipcMain.handle("hooman:stop-shell-job", async (_event, rawRequest) => {
    const { projectId, sessionId, jobId } =
      stopShellJobRequest.parse(rawRequest);
    return registry.stopShellJob(projectId, sessionId, jobId);
  });

  ipcMain.handle("hooman:pick-files", async (_event, folders: unknown) => {
    if (!mainWindow) return [];
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: [
        folders === true ? "openDirectory" : "openFile",
        "multiSelections",
      ],
      title:
        folders === true
          ? "Attach folders to the prompt"
          : "Attach files to the prompt",
    });
    if (result.canceled) return [];
    return Promise.all(result.filePaths.map(attachment));
  });

  ipcMain.handle("hooman:resolve-edit", async (_event, raw) => {
    const {
      projectId,
      sessionId,
      path: target,
      action,
    } = resolveEditRequest.parse(raw);
    const project = registry.get(projectId);
    const edits = pendingEdits.get(`${projectId}:${sessionId}`);
    if (!project || !edits) throw new Error("Session is closed.");
    await edits.resolve(project.cwd, target, action);
  });

  ipcMain.handle("hooman:set-config-option", async (_event, rawRequest) => {
    const { projectId, sessionId, configId, value } =
      setConfigOptionRequest.parse(rawRequest);
    return registry.setConfigOption(projectId, sessionId, configId, value);
  });

  ipcMain.on(
    "hooman:secret-respond",
    (event, requestId: unknown, answer: unknown) => {
      if (
        event.sender !== mainWindow?.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        typeof requestId !== "string"
      )
        return;
      pendingSecrets
        .get(requestId)
        ?.finish(typeof answer === "string" ? answer : undefined);
    },
  );
  ipcMain.on(
    "hooman:permission-respond",
    (_event, requestId: string, optionId: string) => {
      const resolve = pendingPermissions.get(requestId);
      if (!resolve) return;
      pendingPermissions.delete(requestId);
      resolve(optionId);
    },
  );
});

app.on("before-quit", () => {
  registry.stopAll();
  management.stop();
});

app.on("window-all-closed", () => {
  app.quit();
});

async function attachment(file: string) {
  const info = await stat(file);
  const id = randomUUID(),
    name = path.basename(file);
  const mime = (
    {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
    } as Record<string, string>
  )[path.extname(name).toLowerCase()];
  if (mime && info.isFile() && info.size < 22000000)
    return {
      id,
      name,
      kind: "image",
      data: (await readFile(file)).toString("base64"),
      mimeType: mime,
    };
  return {
    id,
    name,
    path: file,
    kind: info.isDirectory() ? "directory" : "file",
  };
}

// Concurrent new chats in the same checkout share one dialog.
const trustPrompts = new Map<string, Promise<void>>();
async function askProjectTrust(cwd: string, explicit = false) {
  const { root, trusted } = projectTrust(cwd);
  if (trusted) {
    if (explicit)
      await dialog.showMessageBox({
        message: "This project is already trusted.",
        detail: root,
      });
    return;
  }
  if (!explicit && trusted === false) return;
  const pending = trustPrompts.get(root);
  if (pending) return pending;
  const prompt = (async () => {
    const options = {
      type: "warning" as const,
      message: "Trust this project?",
      detail:
        root +
        "\n\nProject hooks and MCP servers can run commands as you and access your data. " +
        "Rules in .hooman/allowlist.json can approve tools automatically. " +
        (explicit
          ? "Start a new chat after granting trust."
          : "You can continue without trust and use /trust later."),
      buttons: ["Continue without trust", "Trust project"],
      defaultId: 0,
      cancelId: 0,
    };
    const { response } = await (mainWindow
      ? dialog.showMessageBox(mainWindow, options)
      : dialog.showMessageBox(options));
    setProjectTrust(response === 1, cwd, root);
  })();
  trustPrompts.set(root, prompt);
  try {
    await prompt;
  } finally {
    trustPrompts.delete(root);
  }
}

async function confirm(message: string, detail?: string) {
  const { response } = await dialog.showMessageBox({
    message,
    detail,
    buttons: ["Cancel", "Continue"],
    defaultId: 0,
    cancelId: 0,
    type: "warning",
  });
  return response === 1;
}
function runCli(args: string[], cwd: string, value?: string) {
  const spec = launchSpec(args[0]!, cwd);
  return new Promise<string>((resolve, reject) => {
    const fail = () =>
      reject(
        Error("Hooman command failed. Check the configuration and try again."),
      );
    const child = execFile(
      spec.command,
      [...spec.args, ...args.slice(1)],
      {
        cwd,
        env: spec.env,
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8",
      },
      (err, out) => (err ? fail() : resolve(out)),
    );
    child.stdin?.on("error", fail);
    child.stdin?.end(value);
  });
}
const name = z.string().min(1),
  store = z.enum(["passwd", "secret"]);
const vaultAction = z.union([
  z.object({ type: z.literal("list"), store }),
  z.object({ type: z.enum(["copy", "reference", "delete"]), store, name }),
  z.object({
    type: z.enum(["create", "update"]),
    store,
    replace: z.boolean(),
    entry: z.object({
      name,
      username: z.string().nullish(),
      app: z.string().nullish(),
    }),
  }),
]);
function registerActions() {
  ipcMain.handle("hooman:action", async (_, raw) => {
    const { type } = z.object({ type: name }).parse(raw);
    switch (type) {
      case "vault": {
        const { action, value } = z
          .object({ action: vaultAction, value: name.optional() })
          .parse(raw);
        return performVaultAction(action, {
          run: (args, input) => runCli(args, homedir(), input),
          copy: async (text) => clipboard.writeText(text),
          confirmDelete: confirm,
          ask: async () => value,
        });
      }
      case "confirm":
        return confirm(name.parse(raw.message));
      case "copy":
        return clipboard.writeText(z.string().parse(raw.text));
      case "instructions": {
        const path = homeInstructionsPath();
        await ensureTextFile(path, "");
        const error = await shell.openPath(path);
        if (error) throw Error(error);
        return;
      }
      case "skills":
        return {
          homePath: (await management.getPaths()).skills,
          installed: await management.listSkills(),
        };
      case "describeSkill":
        return management.describeSkill(
          name.parse(raw.slug),
          name.parse(raw.source),
        );
      case "openSkill": {
        const match = (await management.listSkills()).find(
          (s) => s.path === raw.path,
        );
        if (!match) throw Error("Skill is no longer installed.");
        return shell.showItemInFolder(match.path);
      }
    }
    const { projectId } = projectOnlyRequest.parse(raw);
    const project = registry.get(projectId);
    if (!project) throw Error("This project is closed.");
    const { supervisor, cwd } = project;
    switch (type) {
      case "trustProject":
        return askProjectTrust(cwd, true);
      case "settings": {
        const { kind, local, action } = z
          .object({
            kind: z.enum(["config", "mcp"]),
            local: z.boolean(),
            action: z.looseObject({ type: name }),
          })
          .parse(raw);
        if (
          action.type.startsWith("delete") &&
          !(await confirm("Delete “" + name.parse(action.name) + "”?"))
        )
          return;
        const state = settingsDocument(kind, cwd, local, action);
        if (action.type === "openRaw") {
          const error = await shell.openPath(state.path);
          if (error) throw Error(error);
        }
        if (
          kind === "mcp" &&
          (action.type === "authenticate" || action.type === "testServer")
        ) {
          const server = name.parse(action.name);
          const result = await runCli(
            action.type === "authenticate"
              ? ["mcp", "auth", server, "--file", state.path]
              : ["mcp", "status", "--file", state.path, "--test", server],
            local ? cwd : homedir(),
          );
          if (result.trim())
            await dialog.showMessageBox({ message: result.trim() });
          return settingsDocument(kind, cwd, local, { type: "refresh" });
        }
        return state;
      }
      case "references":
        return existingFileReferences(
          z.array(name).max(500).parse(raw.hrefs),
          cwd,
        );
      case "drop":
        return Promise.all(
          z
            .array(name)
            .max(50)
            .parse(raw.uris)
            .map((uri) => attachment(fileURLToPath(uri))),
        );
      case "open": {
        const link = resolveMarkdownLink(name.parse(raw.href), cwd);
        if (!link) return;
        if (link.kind === "external") {
          if (isSafeExternalUrl(link.target))
            await shell.openExternal(link.target);
          return;
        }
        const file =
          link.kind === "fileUri" ? fileURLToPath(link.target) : link.target;
        if (/^[\\/]{2}/.test(file))
          throw Error("Network paths are not supported.");
        const canonical = await realpath(file);
        const rel = path.relative(cwd, canonical);
        if (
          !rel.startsWith("..") &&
          !path.isAbsolute(rel) &&
          canonical.endsWith(".plan.md")
        ) {
          if (raw.edit === true) {
            const error = await shell.openPath(canonical);
            if (error) throw Error(error);
            return;
          }
          return {
            path: canonical,
            name: path.basename(canonical),
            text: await readFile(canonical, "utf8"),
          };
        }
        shell.showItemInFolder(canonical);
        return;
      }
    }
    const { sessionId } = projectSessionRequest.parse(raw);
    const key = projectId + ":" + sessionId;
    const edits = pendingEdits.get(key);
    switch (type) {
      case "update":
        return supervisor.request(
          "_hoomanjs/update_session",
          z
            .object({
              sessionId: name,
              title: name.optional(),
              pinned: z.boolean().optional(),
              archived: z.boolean().optional(),
            })
            .parse(raw),
        );
      case "fork":
        return supervisor.request("session/fork", {
          sessionId,
          cwd,
          mcpServers: [],
        });
      case "suggest":
        return supervisor.request(
          "_hoomanjs/suggest",
          z
            .object({
              sessionId: name,
              id: name,
              cancel: z.boolean().optional(),
            })
            .parse(raw),
        );
      case "side":
        return supervisor.request(
          "_hoomanjs/side",
          z
            .object({
              sessionId: name,
              id: name,
              action: z.enum(["load", "ask", "cancel"]),
              question: z.string().optional(),
            })
            .parse(raw),
        );
      case "voice":
        return supervisor.request(
          "_hoomanjs/voice",
          z
            .object({
              sessionId: name,
              action: z.enum(["start", "stop"]),
              generation: name,
              test: z.boolean().optional(),
            })
            .parse(raw),
        );
      case "steer":
        return supervisor.request("session/prompt", {
          sessionId,
          prompt: z
            .array(promptContentBlockSchema)
            .min(1)
            .max(50)
            .parse(raw.prompt),
          _meta: { "hoomanjs/steer": true },
        });
      case "edits":
        return edits?.list() ?? [];
      case "rewind": {
        const messageId = name.parse(raw.messageId);
        if (!edits || activePrompts.has(key))
          throw Error("Finish the current turn before reverting.");
        if (
          !(await confirm(
            "Revert this turn and all later turns?",
            "Hooman will also restore tracked file edits. Shell commands and external actions cannot be undone.",
          ))
        )
          return false;
        await edits.rewind(
          cwd,
          messageId,
          async () =>
            (
              await supervisor.request<{ reverted: boolean }>(
                "_hoomanjs/rewind_session",
                { sessionId, messageId },
              )
            ).reverted,
        );
        return true;
      }
      default:
        throw Error("Unrecognized desktop action.");
    }
  });
}
