import type {
  SetupRequest,
  SetupStatus,
  TerminalRequest,
  TerminalEvent,
  BrowserRequest,
  BrowserEvent,
} from "../shared/ipc-contract.js";
import type {
  PromptContentBlock,
  SessionConfigOption,
} from "../shared/session-types.js";

export type HoomanNotificationPayload = {
  projectId: string;
  method: string;
  params: {
    sessionId: string;
    update: import("../shared/session-types.js").SessionUpdate;
  };
};

export type HoomanPermissionRequestPayload = {
  requestId: string;
  projectId: string;
  sessionId: string;
  toolCall: {
    title?: string;
    rawInput?: unknown;
    content?: Array<{ content?: { text?: string } }>;
  };
  _meta?: Record<string, unknown>;
  options: Array<{
    optionId: string;
    name: string;
    kind: import("@agentclientprotocol/sdk").PermissionOptionKind;
  }>;
};

export type HoomanSessionSummary = {
  sessionId: string;
  title?: string;
  updatedAt: string;
  _meta?: { pinned: boolean; archived: boolean };
};

export type SkillSearchResult = {
  name: string;
  slug: string;
  source: string;
  installs: number;
};

export type SecretRequest = {
  projectId: string;
  sessionId: string;
  requestId: string;
  question: string;
};

export type HoomanBridge = {
  terminal: (request: TerminalRequest) => Promise<void>;
  onTerminal: (callback: (event: TerminalEvent) => void) => () => void;
  browser: (request: BrowserRequest) => Promise<void>;
  onBrowser: (callback: (event: BrowserEvent) => void) => () => void;
  onSecretRequest: (callback: (request: SecretRequest) => void) => () => void;
  respondToSecret: (requestId: string, answer?: string) => void;
  action: <T = void>(request: Record<string, unknown>) => Promise<T>;
  onShowChat: (
    callback: (target: {
      projectId: string;
      sessionId: string;
      requestId?: string;
    }) => void,
  ) => () => void;
  onExtra: (
    callback: (method: string, params: import("./controller").Extra) => void,
  ) => void;
  setup: (input: SetupRequest) => Promise<void>;
  getSetupStatus: () => Promise<SetupStatus>;
  searchSkills: (query: string) => Promise<SkillSearchResult[]>;
  installSkill: (source: string) => Promise<{ ok: true }>;
  deleteSkill: (folder: string) => Promise<{ ok: true }>;
  getDefaultCwd: () => Promise<{ cwd: string }>;
  chooseProject: () => Promise<string | null>;
  openProject: (cwd: string) => Promise<{ projectId: string; cwd: string }>;
  closeProject: (projectId: string) => Promise<void>;
  listSessions: (
    projectId: string,
  ) => Promise<{ sessions: HoomanSessionSummary[] }>;
  newSession: (
    projectId: string,
  ) => Promise<{ sessionId: string; configOptions: SessionConfigOption[] }>;
  openSession: (
    projectId: string,
    sessionId: string,
  ) => Promise<{ configOptions: SessionConfigOption[] }>;
  closeSession: (projectId: string, sessionId: string) => Promise<void>;
  deleteSession: (projectId: string, sessionId: string) => Promise<void>;
  prompt: (
    projectId: string,
    sessionId: string,
    prompt: PromptContentBlock[],
  ) => Promise<string | undefined>;
  cancel: (projectId: string, sessionId: string) => Promise<void>;
  stopSubagent: (
    projectId: string,
    sessionId: string,
    id: string,
  ) => Promise<{ stopped: boolean }>;
  stopShellJob: (
    projectId: string,
    sessionId: string,
    jobId: string,
  ) => Promise<{ stopped: boolean }>;
  pathForFile: (file: File) => string;
  pickFiles: (
    folders?: boolean,
  ) => Promise<import("../../vscode/src/shared/protocol").AttachmentInfo[]>;
  resolveEdit: (
    projectId: string,
    sessionId: string,
    path: string,
    action: "keep" | "undo",
  ) => Promise<void>;
  setConfigOption: (
    projectId: string,
    sessionId: string,
    configId: string,
    value: string | boolean,
  ) => Promise<{ configOptions: SessionConfigOption[] }>;
  respondToPermission: (requestId: string, optionId: string) => void;
  onNotification: (
    callback: (payload: HoomanNotificationPayload) => void,
  ) => () => void;
  onPermissionCancel: (callback: (id: string) => void) => () => void;
  onPermissionRequest: (
    callback: (payload: HoomanPermissionRequestPayload) => void,
  ) => () => void;
};

declare global {
  interface Window {
    hooman: HoomanBridge;
  }
}
