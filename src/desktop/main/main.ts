import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import type { AcpLaunchSpec } from "../acp-client/index.js";
import { PendingEdits } from "./pending-edits.js";
import { ProjectRegistry } from "./project-registry.js";
import { ManagementClient } from "./management-client.js";
import { getDefaultCwd, setLastProject } from "./last-project.js";
import {
  setupRequest,
  cancelRequest,
  generalSaveRequest,
  llmDeleteRequest,
  llmUpsertRequest,
  mcpDeleteRequest,
  mcpUpsertRequest,
  openProjectRequest,
  projectOnlyRequest,
  projectSessionRequest,
  promptRequest,
  promptToggleRequest,
  providerDeleteRequest,
  providerUpsertRequest,
  searchSaveRequest,
  setConfigOptionRequest,
  skillsDeleteRequest,
  skillsInstallRequest,
  skillsSearchRequest,
  stopShellJobRequest,
  toolToggleRequest,
  resolveEditRequest,
} from "../shared/ipc-contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

// Use the compiled checkout during development, including after packaging.
function launchSpec(
  subcommand: "acp" | "management",
  cwd: string,
): AcpLaunchSpec {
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

let mainWindow: BrowserWindow | null = null;
const pendingPermissions = new Map<string, (optionId: string) => void>();
const pendingEdits = new Map<string, PendingEdits>();
const sessionUnsubscribers = new Map<string, () => void>();

const registry = new ProjectRegistry(
  (cwd) => launchSpec("acp", cwd),
  (projectId, params, signal) => {
    return new Promise<string>((resolve, reject) => {
      const requestId = randomUUID();
      const cancel = () => {
        pendingPermissions.delete(requestId);
        mainWindow?.webContents.send("hooman:permission-cancel", requestId);
        reject(new Error("Permission request cancelled"));
      };
      signal.addEventListener("abort", cancel, { once: true });
      pendingPermissions.set(requestId, (optionId) => {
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
    });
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
      edits.track(notification.update);
      mainWindow?.webContents.send("hooman:acp-notification", {
        projectId,
        method: "session/update",
        params: notification,
      });
    },
  );
  pendingEdits.set(key, edits);
  sessionUnsubscribers.set(key, () => {
    pendingEdits.delete(key);
    unsubscribe();
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: "#0b1120",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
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

app.whenReady().then(() => {
  createWindow();

  ipcMain.handle("hooman:setup-status", () => management.setupStatus());

  ipcMain.handle("hooman:setup", (_event, raw) =>
    management.setup(setupRequest.parse(raw)),
  );

  ipcMain.handle("hooman:management-summary", async () => ({
    config: await management.getConfig(),
    mcpServers: await management.listMcpServers(),
    skills: await management.listSkills(),
  }));

  ipcMain.handle("hooman:mcp-upsert", async (_event, rawRequest) => {
    const { name, transport } = mcpUpsertRequest.parse(rawRequest);
    return management.upsertMcpServer(name, transport);
  });

  ipcMain.handle("hooman:mcp-delete", async (_event, rawRequest) => {
    const { name } = mcpDeleteRequest.parse(rawRequest);
    return management.deleteMcpServer(name);
  });

  ipcMain.handle("hooman:provider-upsert", async (_event, rawRequest) => {
    const { name, provider, options } = providerUpsertRequest.parse(rawRequest);
    return management.upsertProvider({ name, provider, options });
  });

  ipcMain.handle("hooman:provider-delete", async (_event, rawRequest) => {
    const { name } = providerDeleteRequest.parse(rawRequest);
    return management.deleteProvider(name);
  });

  ipcMain.handle("hooman:llm-upsert", async (_event, rawRequest) => {
    const {
      name,
      provider,
      options,
      metadata,
      default: isDefault,
    } = llmUpsertRequest.parse(rawRequest);
    return management.upsertLlm({
      name,
      provider,
      options,
      ...(metadata !== undefined ? { metadata } : {}),
      ...(isDefault !== undefined ? { default: isDefault } : {}),
    });
  });

  ipcMain.handle("hooman:llm-delete", async (_event, rawRequest) => {
    const { name } = llmDeleteRequest.parse(rawRequest);
    return management.deleteLlm(name);
  });

  ipcMain.handle("hooman:general-save", async (_event, rawRequest) => {
    return management.saveGeneral(generalSaveRequest.parse(rawRequest));
  });

  ipcMain.handle("hooman:prompt-toggle", async (_event, rawRequest) => {
    const { key, value } = promptToggleRequest.parse(rawRequest);
    return management.setPromptToggle(key, value);
  });

  ipcMain.handle("hooman:tool-toggle", async (_event, rawRequest) => {
    const { key, value } = toolToggleRequest.parse(rawRequest);
    return management.setToolToggle(key, value);
  });

  ipcMain.handle("hooman:search-save", async (_event, rawRequest) => {
    return management.saveSearch(searchSaveRequest.parse(rawRequest));
  });

  ipcMain.handle("hooman:open-config-file", async () => {
    const paths = await management.getPaths();
    return shell.openPath(paths.config);
  });

  ipcMain.handle("hooman:open-mcp-file", async () => {
    const paths = await management.getPaths();
    return shell.openPath(paths.mcp);
  });

  ipcMain.handle("hooman:open-skills-folder", async () => {
    const paths = await management.getPaths();
    return shell.openPath(paths.skills);
  });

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
    registry.closeProject(projectId);
  });

  ipcMain.handle("hooman:list-sessions", async (_event, rawRequest) => {
    const { projectId } = projectOnlyRequest.parse(rawRequest);
    return registry.listSessions(projectId);
  });

  ipcMain.handle("hooman:new-session", async (_event, rawRequest) => {
    const { projectId } = projectOnlyRequest.parse(rawRequest);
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
    await registry.prompt(projectId, sessionId, prompt);
  });

  ipcMain.handle("hooman:cancel", async (_event, rawRequest) => {
    const { projectId, sessionId } = cancelRequest.parse(rawRequest);
    await registry.cancel(projectId, sessionId);
  });

  ipcMain.handle("hooman:stop-shell-job", async (_event, rawRequest) => {
    const { projectId, sessionId, jobId } =
      stopShellJobRequest.parse(rawRequest);
    return registry.stopShellJob(projectId, sessionId, jobId);
  });

  ipcMain.handle("hooman:pick-files", async () => {
    if (!mainWindow) return [];
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile", "openDirectory", "multiSelections"],
      title: "Attach files to the prompt",
    });
    if (result.canceled) return [];
    return Promise.all(
      result.filePaths.map(async (filePath) => {
        const info = await stat(filePath);
        return {
          uri: pathToFileURL(filePath).toString(),
          name: path.basename(filePath),
          kind: info.isDirectory() ? ("directory" as const) : ("file" as const),
          size: info.isDirectory() ? undefined : info.size,
        };
      }),
    );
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
