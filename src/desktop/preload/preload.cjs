"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

/**
 * Narrow, typed bridge. The renderer never receives `ipcRenderer`, `require`,
 * or any Node/Electron object — only these specific operations, validated
 * again against Zod schemas on the main-process side.
 */
contextBridge.exposeInMainWorld("hooman", {
  terminal: (request) => ipcRenderer.invoke("hooman:terminal", request),
  onTerminal: (callback) => {
    const listener = (_, event) => callback(event);
    ipcRenderer.on("hooman:terminal-event", listener);
    return () => ipcRenderer.removeListener("hooman:terminal-event", listener);
  },
  browser: (request) => ipcRenderer.invoke("hooman:browser", request),
  onBrowser: (callback) => {
    const listener = (_, event) => callback(event);
    ipcRenderer.on("hooman:browser-event", listener);
    return () => ipcRenderer.removeListener("hooman:browser-event", listener);
  },
  action: (request) => ipcRenderer.invoke("hooman:action", request),
  onShowChat: (callback) => {
    const listener = (_event, target) => callback(target);
    ipcRenderer.on("hooman:show-chat", listener);
    return () => ipcRenderer.removeListener("hooman:show-chat", listener);
  },
  onExtra: (callback) => {
    ipcRenderer.on("hooman:extra", (_, method, params) =>
      callback(method, params),
    );
  },
  setup: (input) => ipcRenderer.invoke("hooman:setup", input),
  getSetupStatus: () => ipcRenderer.invoke("hooman:setup-status"),
  searchSkills: (query) =>
    ipcRenderer.invoke("hooman:skills-search", { query }),
  installSkill: (source) =>
    ipcRenderer.invoke("hooman:skills-install", { source }),
  deleteSkill: (folder) =>
    ipcRenderer.invoke("hooman:skills-delete", { folder }),
  getDefaultCwd: () => ipcRenderer.invoke("hooman:get-default-cwd"),
  chooseProject: () => ipcRenderer.invoke("hooman:choose-project"),
  openProject: (cwd) => ipcRenderer.invoke("hooman:open-project", { cwd }),
  closeProject: (projectId) =>
    ipcRenderer.invoke("hooman:close-project", { projectId }),
  listSessions: (projectId) =>
    ipcRenderer.invoke("hooman:list-sessions", { projectId }),
  newSession: (projectId) =>
    ipcRenderer.invoke("hooman:new-session", { projectId }),
  openSession: (projectId, sessionId) =>
    ipcRenderer.invoke("hooman:open-session", { projectId, sessionId }),
  closeSession: (projectId, sessionId) =>
    ipcRenderer.invoke("hooman:close-session", { projectId, sessionId }),
  deleteSession: (projectId, sessionId) =>
    ipcRenderer.invoke("hooman:delete-session", { projectId, sessionId }),
  prompt: (projectId, sessionId, prompt) =>
    ipcRenderer.invoke("hooman:prompt", { projectId, sessionId, prompt }),
  cancel: (projectId, sessionId) =>
    ipcRenderer.invoke("hooman:cancel", { projectId, sessionId }),
  stopSubagent: (projectId, sessionId, id) =>
    ipcRenderer.invoke("hooman:stop-subagent", { projectId, sessionId, id }),
  stopShellJob: (projectId, sessionId, jobId) =>
    ipcRenderer.invoke("hooman:stop-shell-job", {
      projectId,
      sessionId,
      jobId,
    }),
  pickFiles: (folders = false) =>
    ipcRenderer.invoke("hooman:pick-files", folders),
  pathForFile: (file) => webUtils.getPathForFile(file),
  resolveEdit: (projectId, sessionId, path, action) =>
    ipcRenderer.invoke("hooman:resolve-edit", {
      projectId,
      sessionId,
      path,
      action,
    }),
  setConfigOption: (projectId, sessionId, configId, value) =>
    ipcRenderer.invoke("hooman:set-config-option", {
      projectId,
      sessionId,
      configId,
      value,
    }),
  onSecretRequest: (callback) => {
    const listener = (_, request) => callback(request);
    ipcRenderer.on("hooman:secret-request", listener);
    return () => ipcRenderer.removeListener("hooman:secret-request", listener);
  },
  respondToSecret: (requestId, answer) =>
    ipcRenderer.send("hooman:secret-respond", requestId, answer),
  respondToPermission: (requestId, optionId) =>
    ipcRenderer.send("hooman:permission-respond", requestId, optionId),
  onNotification: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("hooman:acp-notification", listener);
    return () =>
      ipcRenderer.removeListener("hooman:acp-notification", listener);
  },
  onPermissionCancel: (callback) => {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on("hooman:permission-cancel", listener);
    return () =>
      ipcRenderer.removeListener("hooman:permission-cancel", listener);
  },
  onPermissionRequest: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("hooman:permission-request", listener);
    return () =>
      ipcRenderer.removeListener("hooman:permission-request", listener);
  },
});
