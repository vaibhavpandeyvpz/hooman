import { createSignal } from "solid-js";
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import type {
  AttachmentInfo,
  InboundMessage,
  OutboundMessage,
  TabInfo,
  SessionRowInfo,
  QueuedPromptInfo,
  ShellJobInfo,
  ModelRetryInfo,
  ModelDownloadInfo,
  WebviewRoute,
  PlanEditorStateInfo,
} from "../../vscode/src/shared/protocol";
import type {
  ConfigEditorAction,
  McpEditorAction,
  SkillsViewAction,
  SkillsViewStateInfo,
} from "../../vscode/src/shared/settings";
import type { VaultAction } from "../../vscode/src/shared/vault";
import type { VoiceEvent } from "../../core/voice/types";
import type { FileDiff, PromptContentBlock } from "../shared/session-types";
import { lineDiffStats } from "../../vscode/src/line-diff-stats";
import { toolInputText } from "../../vscode/webview/lib/tool-format";
import type { SecretRequest } from "./global";
import {
  state,
  closeSessionsPanel,
  changeSide,
  requestStickToBottom,
} from "../../vscode/webview/store";

const api = window.hooman;
type Project = { projectId: string; cwd: string };
type Chat = TabInfo & {
  projectId: string;
  queue: QueuedPromptInfo[];
  jobs: Map<string, ShellJobInfo>;
  echo: boolean;
};
const tabs = new Map<string, Chat>();
const permissions = new Map<string, Chat>();
// Only metadata is retained. The masked answer stays in the input until it is sent.
const [secretRequests, setSecretRequests] = createSignal<SecretRequest[]>([]);
export const activeSecretRequest = () =>
  secretRequests().find(
    (request) => request.sessionId === state.activeSessionId,
  );
const [projects, setProjects] = createSignal<Project[]>([]);
const [project, setProject] = createSignal<Project>();
const [pending, setPending] = createSignal("Starting Hooman…");
const [error, setError] = createSignal("");
const [diff, setDiff] = createSignal<FileDiff>();
const [image, setImage] = createSignal<AttachmentInfo>();
const [picker, setPicker] = createSignal<string>();
const [secret, setSecret] = createSignal<{
  name: string;
  resolve: (value?: string) => void;
}>();
export {
  projects,
  project,
  pending,
  error,
  setError,
  diff,
  setDiff,
  image,
  setImage,
  picker,
  setPicker,
  secret,
  setSecret,
};
export const basename = (path: string) =>
  path.split(/[\\/]/).filter(Boolean).at(-1) || path;
const active = () => tabs.get(state.activeSessionId ?? "");
const keys = (chat: Chat) => ({
  projectId: chat.projectId,
  sessionId: chat.sessionId,
});
function send(data: OutboundMessage) {
  window.dispatchEvent(new MessageEvent("message", { data }));
}
function route(route: WebviewRoute) {
  send({ type: "route", route });
}
function describe(e: unknown) {
  return (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method .*?: Error: /,
    "",
  );
}
export function run(promise: Promise<unknown>) {
  void promise.catch((e) => setError(describe(e)));
}
const confirm = (message: string) =>
  api.action<boolean>({ type: "confirm", message });
function sync(id = state.activeSessionId) {
  send({
    type: "tabs",
    tabs: Array.from(
      tabs.values(),
      ({
        sessionId,
        title,
        unused,
        busy,
        pending,
        loading,
        loadError,
        unread,
        pendingPermissions,
        cwd,
      }) => ({
        sessionId,
        title,
        unused,
        busy,
        pending,
        loading,
        loadError,
        unread,
        pendingPermissions,
        cwd,
      }),
    ),
    activeSessionId: id,
  });
}
let refreshId = 0;
async function history() {
  const token = ++refreshId;
  const rows = await Promise.all(
    projects().map(async (p) => {
      const { sessions } = await api.listSessions(p.projectId);
      return sessions.map((s): SessionRowInfo => ({
        sessionId: s.sessionId,
        title: s.title || "New chat",
        cwd: p.cwd,
        updatedAt: s.updatedAt,
        pinned: !!s._meta?.pinned,
        archived: !!s._meta?.archived,
        current: s.sessionId === state.activeSessionId,
        busy: !!tabs.get(s.sessionId)?.busy,
      }));
    }),
  );
  if (token === refreshId)
    send({
      type: "sessions",
      sessions: rows
        .flat()
        .sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) ||
            String(b.updatedAt).localeCompare(String(a.updatedAt)),
        ),
    });
}
function activate(chat: Chat) {
  if (voice && voice.chat !== chat) stopVoice();
  chat.unread = false;
  setProject(projects().find((p) => p.projectId === chat.projectId));
  closeSessionsPanel();
  route("/chat");
  sync(chat.sessionId);
}
export function revealNotification(
  projectId: string,
  sessionId: string,
  requestId?: string,
) {
  const chat = tabs.get(sessionId);
  if (
    !chat ||
    chat.projectId !== projectId ||
    (requestId && permissions.get(requestId) !== chat)
  )
    return false;
  const target = secretRequests().find((r) => r.requestId === requestId);
  if (target)
    setSecretRequests((rows) => [target, ...rows.filter((r) => r !== target)]);
  activate(chat);
  return true;
}
async function open(
  p: Project,
  id?: string,
  title = "New chat",
  retry = false,
) {
  if (id && tabs.has(id) && !retry) {
    activate(tabs.get(id)!);
    return;
  }
  if (!id) setPending("Starting chat…");
  try {
    const created = id ? undefined : await api.newSession(p.projectId);
    const sessionId = id ?? created!.sessionId;
    const chat: Chat = {
      ...p,
      sessionId,
      title,
      unused: !id,
      busy: false,
      pending: false,
      loading: !!id,
      queue: [],
      jobs: new Map(),
      echo: false,
    };
    tabs.set(sessionId, chat);
    if (id) send({ type: "clear", sessionId });
    activate(chat);
    try {
      const { configOptions } =
        created ?? (await api.openSession(p.projectId, sessionId));
      if (tabs.get(sessionId) !== chat) return;
      send({ type: "configOptions", sessionId, configOptions });
    } catch (e) {
      chat.loadError = describe(e);
    } finally {
      chat.loading = false;
      sync();
    }
    run(history());
  } finally {
    if (!id) setPending("");
  }
}
export async function switchProject(cwd: string) {
  if (voice) stopVoice();
  setPending("Opening " + basename(cwd) + "…");
  setError("");
  try {
    const p = await api.openProject(cwd);
    setProjects((old) => [
      p,
      ...old.filter((o) => o.projectId !== p.projectId),
    ]);
    setProject(p);
    const tab = [...tabs.values()].find((t) => t.projectId === p.projectId);
    if (tab) {
      activate(tab);
      return;
    }
    await history();
    const last = state.persistedSessions
      .filter((s) => s.cwd === p.cwd && !s.archived)
      .sort((a, b) =>
        String(b.updatedAt).localeCompare(String(a.updatedAt)),
      )[0];
    await open(p, last?.sessionId, last?.title);
  } finally {
    setPending("");
  }
}
export async function chooseProject() {
  const cwd = await api.chooseProject();
  if (cwd) await switchProject(cwd);
}
export async function closeProject(folder: Project) {
  const chats = [...tabs.values()].filter(
    (t) => t.projectId === folder.projectId,
  );
  if (chats.some((t) => t.busy || t.queue.length || t.loading))
    throw Error("Finish or stop this project's active chats first.");
  if (
    !(await confirm(
      "Close " +
        basename(folder.cwd) +
        " and its tabs? This ends its terminals. Saved history will remain on disk.",
    ))
  )
    return;
  if (voice?.chat.projectId === folder.projectId) stopVoice();
  for (const chat of chats)
    if (chat.unused) await api.deleteSession(folder.projectId, chat.sessionId);
  await api.closeProject(folder.projectId);
  for (const chat of chats) forget(chat.sessionId);
  setProjects((old) => old.filter((o) => o !== folder));
  sync(active()?.sessionId ?? null);
  if (project()?.projectId === folder.projectId) {
    setProject(projects()[0]);
    if (project()) await switchProject(project()!.cwd);
  }
  await history();
}
function forget(id: string) {
  setSecretRequests((rows) => rows.filter((r) => r.sessionId !== id));
  tabs.delete(id);
  send({ type: "clear", sessionId: id });
  for (const [key, t] of permissions)
    if (t.sessionId === id) permissions.delete(key);
}
function owner(id: string) {
  const cwd =
    state.persistedSessions.find((s) => s.sessionId === id)?.cwd ??
    tabs.get(id)?.cwd;
  const p = projects().find((p) => p.cwd === cwd);
  if (!p) throw Error("Open the project first.");
  return p;
}
async function close(id: string, remove = false) {
  const chat = tabs.get(id),
    p = owner(id);
  if (chat?.loading) return;
  if (
    remove ||
    chat?.busy ||
    chat?.queue.length ||
    state.sessions[id]?.composerText
  ) {
    if (
      !(await confirm(
        remove
          ? "Permanently delete this chat?"
          : "Close this chat and discard unsent prompts or interrupt the current turn?",
      ))
    )
      return;
  }
  if (voice?.chat === chat) stopVoice();
  if (remove || chat?.unused) await api.deleteSession(p.projectId, id);
  else await api.closeSession(p.projectId, id);
  forget(id);
  if (state.activeSessionId === id) {
    const next = [...tabs.values()].at(-1);
    if (next) activate(next);
    else {
      sync(null);
      await open(p);
    }
  } else sync();
  await history();
}
export async function start() {
  setPending("Starting Hooman…");
  setError("");
  try {
    const status = await api.getSetupStatus();
    if (!status.configured) {
      document.body.dataset.providers = status.providers
        .map((p) => p.id)
        .join(",");
      route("/");
      return;
    }
    route("/chat");
    await switchProject((await api.getDefaultCwd()).cwd);
  } finally {
    setPending("");
  }
}

function fileUri(file: string) {
  const path = file.replaceAll("\\", "/");
  return (
    "file://" +
    (path.startsWith("/") ? "" : "/") +
    path
      .split("/")
      .map((part, i) =>
        i === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part),
      )
      .join("/")
  );
}
export function droppedFileUri(file: File) {
  const path = api.pathForFile(file);
  return path ? fileUri(path) : undefined;
}
export async function attachFolders() {
  const chat = active();
  if (!chat) return;
  const attachments = await api.pickFiles(true);
  if (tabs.get(chat.sessionId) === chat && attachments.length)
    send({ type: "attachments", sessionId: chat.sessionId, attachments });
}
function blocks(item: QueuedPromptInfo) {
  const result: PromptContentBlock[] = [];
  if (item.text) result.push({ type: "text", text: item.text });
  for (const a of item.attachments ?? []) {
    if (a.path) {
      result.push({
        type: "resource_link",
        name: a.name,
        uri: fileUri(a.path),
      });
    } else if (a.data && a.kind === "image")
      result.push({
        type: "image",
        data: a.data,
        mimeType: a.mimeType ?? "image/png",
      });
    else if (a.data)
      result.push({
        type: "resource",
        resource: {
          uri: "attachment:///" + encodeURIComponent(a.name),
          mimeType: a.mimeType,
          blob: a.data,
        },
      });
  }
  return result;
}
function queue(chat: Chat) {
  send({ type: "queue", sessionId: chat.sessionId, items: [...chat.queue] });
}
async function prompt(chat: Chat, item: QueuedPromptInfo, echo = false) {
  const { sessionId, projectId } = chat;
  if (chat.busy) {
    chat.queue.push(item);
    queue(chat);
    return;
  }
  chat.busy = true;
  chat.unused = false;
  chat.echo = echo;
  send({ type: "promptStart", sessionId });
  sync();
  let success = false;
  let suggestionId: string | undefined;
  try {
    suggestionId = await api.prompt(projectId, sessionId, blocks(item));
    success = true;
  } catch (e) {
    if (tabs.get(sessionId) !== chat) return;
    send({ type: "error", sessionId, message: describe(e) });
    if (echo) {
      chat.queue.unshift(item);
      queue(chat);
    } else
      send({
        type: "queueEditText",
        sessionId,
        text: item.text,
        attachments: item.attachments,
      });
  } finally {
    if (tabs.get(sessionId) === chat) {
      chat.busy = false;
      chat.unread = active() !== chat;
      send({ type: "promptEnd", sessionId, suggestionId });
      sync();
      run(history());
      if (success && chat.queue.length) {
        const next = chat.queue.shift()!;
        queue(chat);
        run(prompt(chat, next, true));
      }
    }
  }
}
async function steer(chat: Chat, item: QueuedPromptInfo) {
  await api.action({ type: "steer", ...keys(chat), prompt: blocks(item) });
}
async function dequeue(chat: Chat, id?: string) {
  const i = id ? chat.queue.findIndex((item) => item.id === id) : 0;
  if (i < 0) return;
  const items = chat.queue.splice(i, id ? 1 : chat.queue.length);
  queue(chat);
  for (const [n, item] of items.entries()) {
    try {
      if (chat.busy) await steer(chat, item);
      else await prompt(chat, item, true);
    } catch (e) {
      chat.queue.splice(i, 0, ...items.slice(n));
      queue(chat);
      throw e;
    }
  }
}

async function refreshEdits(chat: Chat) {
  const changes = await api.action<FileDiff[]>({
    type: "edits",
    ...keys(chat),
  });
  if (tabs.get(chat.sessionId) === chat)
    send({
      type: "edits",
      sessionId: chat.sessionId,
      edits: changes.map((d) => ({
        path: d.path,
        name: basename(d.path),
        created: d.oldText === null,
        ...lineDiffStats(d.oldText ?? "", d.newText),
      })),
    });
  return changes;
}
function jobs(chat: Chat) {
  send({
    type: "shellJobs",
    sessionId: chat.sessionId,
    jobs: [...chat.jobs.values()],
  });
}
function update(sessionId: string, u: SessionUpdate) {
  const chat = tabs.get(sessionId);
  if (!chat) {
    // session/new advertises slash commands before it returns the session ID.
    if (u.sessionUpdate === "available_commands_update")
      send({ type: "update", sessionId, update: u });
    return;
  }
  if (
    u.sessionUpdate === "user_message_chunk" &&
    chat.busy &&
    !chat.echo &&
    !u._meta?.["hoomanjs/steered"]
  ) {
    if (u.messageId)
      send({ type: "turnStarted", sessionId, messageId: u.messageId });
    return;
  }
  if (u.sessionUpdate === "session_info_update" && u.title) {
    chat.title = u.title;
    sync();
    run(history());
  }
  if (u.sessionUpdate === "config_option_update")
    send({ type: "configOptions", sessionId, configOptions: u.configOptions });
  if (
    (u.sessionUpdate === "tool_call_update" ||
      u.sessionUpdate === "tool_call") &&
    u.content?.some((c) => c.type === "diff")
  )
    run(refreshEdits(chat));
  const job = u._meta?.["hoomanjs/shell_job"] as
    | { job_id: string; event: string; description?: string; status?: string }
    | undefined;
  if (job?.job_id) {
    if (["completed", "failed", "stopped"].includes(job.event))
      chat.jobs.delete(job.job_id);
    else
      chat.jobs.set(job.job_id, {
        jobId: job.job_id,
        description: job.description ?? job.job_id,
        status: job.status ?? job.event,
      });
    jobs(chat);
  }
  send({ type: "update", sessionId, update: u });
}
api.onNotification(({ params }) => update(params.sessionId, params.update));
function trackRequest(chat: Chat, requestId: string) {
  permissions.set(requestId, chat);
  chat.pendingPermissions = (chat.pendingPermissions ?? 0) + 1;
  sync();
  if (voice?.chat === chat) stopVoice("Mic off for review.");
}
api.onSecretRequest((request) => {
  const chat = tabs.get(request.sessionId);
  if (!chat || chat.projectId !== request.projectId) {
    api.respondToSecret(request.requestId);
    return;
  }
  trackRequest(chat, request.requestId);
  if (state.sessions[request.sessionId]?.side.open)
    changeSide({ open: false }, request.sessionId);
  setSecretRequests((rows) => [...rows, request]);
  requestStickToBottom(request.sessionId);
});
api.onPermissionRequest(
  ({ sessionId, requestId, toolCall, options, _meta }) => {
    const chat = tabs.get(sessionId);
    if (!chat) return;
    trackRequest(chat, requestId);
    const expiresAt = _meta?.["hoomanjs/expires_at"];
    const question = _meta?.["hoomanjs/ask_user"] === true;
    send({
      type: "permission",
      sideId:
        typeof _meta?.["hoomanjs/side"] === "string"
          ? _meta["hoomanjs/side"]
          : undefined,
      sessionId,
      requestId,
      title: toolCall.title ?? "Tool call",
      detail:
        toolCall.content?.find((c) => c.content?.text)?.content?.text ??
        (question ? undefined : toolInputText(toolCall.rawInput)),
      options,
      question,
      expiresAt: typeof expiresAt === "number" ? expiresAt : undefined,
    });
  },
);
function resolvePermission(requestId: string) {
  const chat = permissions.get(requestId);
  if (!chat) return;
  permissions.delete(requestId);
  chat.pendingPermissions = (chat.pendingPermissions ?? 1) - 1;
  sync();
  if (secretRequests().some((r) => r.requestId === requestId)) {
    setSecretRequests((rows) => rows.filter((r) => r.requestId !== requestId));
    return;
  }
  send({ type: "permissionResolved", sessionId: chat.sessionId, requestId });
}
api.onPermissionCancel(resolvePermission);
let voice: { chat: Chat; generation: string; test: boolean } | undefined;
function stopVoice(text = "") {
  if (!voice) return;
  const { chat, generation } = voice;
  voice = undefined;
  send({ type: "voice", active: false, text });
  run(api.action({ type: "voice", ...keys(chat), generation, action: "stop" }));
}
export type Extra = { sessionId: string } & (
  | ModelRetryInfo
  | ModelDownloadInfo
  | import("../../core/side/types").SideDelta
  | (VoiceEvent & { generation: string })
);
api.onExtra((method, data) => {
  const { sessionId } = data,
    chat = tabs.get(sessionId);
  if (!chat) return;
  if (method === "_hoomanjs/side_delta" && "delta" in data) {
    send({ type: "sideDelta", sessionId, id: data.id, delta: data.delta });
    return;
  }
  if (method === "_hoomanjs/model_download") {
    const download = data as ModelDownloadInfo;
    send({
      type: "download",
      sessionId,
      download: download.status === "done" ? null : download,
    });
    return;
  }
  if (method === "_hoomanjs/model_retry") {
    send({ type: "retry", sessionId, retry: data as ModelRetryInfo });
    return;
  }
  if (
    !("generation" in data) ||
    voice?.generation !== data.generation ||
    voice.chat !== chat
  )
    return;
  const { text, type, command, screen } = data;
  if (
    type === "error" ||
    command === "off" ||
    (voice.test && type === "final")
  ) {
    stopVoice(command ? "" : text);
    return;
  }
  if (type !== "final") {
    send({
      type: "voice",
      active: true,
      text,
      screen,
      live: type === "partial",
    });
    return;
  }
  if (command === "cancel") {
    if (chat.busy) run(api.cancel(chat.projectId, sessionId));
    return;
  }
  if (chat.pendingPermissions) {
    stopVoice("Mic off for review.");
    return;
  }
  const item = { text, id: crypto.randomUUID() };
  run(chat.busy ? steer(chat, item) : prompt(chat, item, true));
});

async function settings(
  kind: "config" | "mcp",
  action: ConfigEditorAction | McpEditorAction,
  local = state.route.endsWith("/project"),
) {
  if (
    action.type === "openRelatedGlobal" ||
    action.type === "openRelatedProject"
  ) {
    return navigate(
      ("/" +
        kind +
        (action.type === "openRelatedGlobal"
          ? "/global"
          : "/project")) as WebviewRoute,
    );
  }
  const request = {
    type: "settings",
    kind,
    projectId: project()?.projectId,
    local,
    action,
  };
  if (kind === "config") {
    const cfg =
      await api.action<
        import("../../vscode/src/shared/settings").ConfigEditorStateInfo
      >(request);
    if (cfg) send({ type: "configEditorState", state: cfg });
  } else {
    const mcp =
      await api.action<
        import("../../vscode/src/shared/settings").McpEditorStateInfo
      >(request);
    if (mcp) send({ type: "mcpEditorState", state: mcp });
  }
}
let catalog: SkillsViewStateInfo = {
  busy: false,
  searched: false,
  installed: [],
  results: [],
  query: "",
  homePath: "",
};
async function skills(a: SkillsViewAction) {
  if (catalog.busy) return;
  catalog = {
    ...catalog,
    busy: true,
    error: undefined,
    notice: undefined,
    busyMessage: "Working…",
  };
  send({ type: "skillsViewState", state: catalog });
  try {
    switch (a.type) {
      case "remove":
        if (await confirm("Remove " + a.displayName + "?"))
          await api.deleteSkill(a.folder);
        break;
      case "openSkill":
        await api.action({ type: "openSkill", path: a.path });
        break;
      case "installSource":
        await api.installSkill(a.source);
        break;
      case "installSearchResult":
        await api.installSkill(a.slug);
        break;
      case "search":
        catalog = {
          ...catalog,
          query: a.query,
          searched: true,
          results: a.query.trim() ? await api.searchSkills(a.query) : [],
        };
        break;
      case "describeSkill": {
        const row = catalog.results.find((r) => r.slug === a.slug);
        if (!row) break;
        const description = await api.action<string>({
          type: "describeSkill",
          slug: row.slug,
          source: row.source,
        });
        catalog = {
          ...catalog,
          results: catalog.results.map((r) =>
            r === row ? { ...r, description } : r,
          ),
        };
        break;
      }
    }
    if (a.type !== "search" && a.type !== "describeSkill")
      catalog = {
        ...catalog,
        ...(await api.action<
          Pick<SkillsViewStateInfo, "installed" | "homePath">
        >({ type: "skills" })),
      };
  } catch (e) {
    catalog = { ...catalog, error: describe(e) };
  } finally {
    catalog = { ...catalog, busy: false, busyMessage: undefined };
    send({ type: "skillsViewState", state: catalog });
  }
}
async function vault(action: VaultAction) {
  try {
    let value: string | undefined;
    if (
      "entry" in action &&
      (action.type === "create" || action.store === "secret" || action.replace)
    ) {
      value = await new Promise<string | undefined>((resolve) =>
        setSecret({ name: action.entry.name, resolve }),
      );
      if (!value) {
        send({ type: "vaultResult", result: {} });
        return;
      }
    }
    send({
      type: "vaultResult",
      result: await api.action({ type: "vault", action, value }),
    });
  } catch {
    send({
      type: "vaultResult",
      result: { error: "Check the entry name and access to the local vault." },
    });
  }
}
export async function navigate(path: WebviewRoute) {
  setError("");
  closeSessionsPanel();
  if (path !== "/chat") stopVoice();
  route(path);
  if (path.startsWith("/config/"))
    await settings("config", { type: "refresh" });
  if (path.startsWith("/mcp/")) await settings("mcp", { type: "refresh" });
  if (path === "/skills") await skills({ type: "refresh" });
}
async function openLink(href: string, edit = false) {
  if (!project() && /^https?:/.test(href)) {
    window.open(href, "_blank", "noopener");
    return;
  }
  const plan = await api.action<PlanEditorStateInfo | undefined>({
    type: "open",
    projectId: project()?.projectId,
    href,
    edit,
  });
  if (plan) {
    const options = state.sessions[state.activeSessionId ?? ""]?.configOptions;
    send({
      type: "planState",
      state: {
        ...plan,
        modelLabel: String(
          options?.find((o) => o.id === "model")?.currentValue ?? "Model",
        ),
        busy: !!active()?.busy,
        dirty: false,
      },
    });
    await navigate(`/plans/${plan.name}`);
  }
}
async function config(chat: Chat, id: string, value: string | boolean) {
  const { configOptions } = await api.setConfigOption(
    chat.projectId,
    chat.sessionId,
    id,
    value,
  );
  send({ type: "configOptions", sessionId: chat.sessionId, configOptions });
  if (state.route.startsWith("/plans/") && state.planView)
    await openLink(state.planView.path);
}
export function trustProject(args: string) {
  const current = project();
  if (!current || args.trim()) {
    setError("Open a project and use /trust without arguments.");
    return;
  }
  run(api.action({ type: "trustProject", projectId: current.projectId }));
}

export function newChat() {
  if (project()) run(open(project()!));
  else run(chooseProject());
}
async function handle(m: InboundMessage) {
  const chat =
    "sessionId" in m && m.sessionId ? tabs.get(m.sessionId) : active();
  switch (m.type) {
    case "ready":
    case "sessionsClosed":
      return;
    case "validateOnboardingProvider":
    case "completeOnboarding": {
      const validateOnly = m.type === "validateOnboardingProvider";
      send({
        type: "onboardingStatus",
        phase: validateOnly ? "listing" : "writing",
      });
      try {
        await api.setup({ ...m, validateOnly });
        send({
          type: "onboardingStatus",
          phase: validateOnly ? "validated" : "done",
        });
        if (!validateOnly) await start();
      } catch (e) {
        send({
          type: "onboardingStatus",
          phase: "error",
          message: describe(e),
        });
      }
      return;
    }
    case "configEditorAction":
      return settings("config", m.action);
    case "mcpEditorAction":
      return settings("mcp", m.action);
    case "skillsViewAction":
      return skills(m.action);
    case "vaultAction":
      return vault(m.action);
    case "openLink":
      return openLink(m.href);
    case "openAttachment":
      if (m.attachment.path) return openLink(m.attachment.path);
      if (m.attachment.data) setImage(m.attachment);
      return;
    case "listSessions":
    case "refreshSessionRows":
      return history();
    case "copySessionText":
      return api.action({ type: "copy", text: m.text });
    case "newChat":
      return newChat();
    case "openSession":
      return open(owner(m.sessionId), m.sessionId, m.title);
    case "deleteSession":
      return close(m.sessionId, true);
    case "updateSession": {
      const p = owner(m.sessionId);
      await api.action({ ...m, type: "update", projectId: p.projectId });
      if (chat && m.title) {
        chat.title = m.title;
        sync();
      }
      await history();
      return;
    }
    case "permissionResponse":
      api.respondToPermission(m.requestId, m.optionId);
      resolvePermission(m.requestId);
      return;
  }
  if (!chat) return;
  const { sessionId, projectId } = chat;
  switch (m.type) {
    case "suggest": {
      const result = await api
        .action<{ text?: string }>({ ...m, projectId })
        .catch(() => undefined);
      if (!m.cancel)
        send({ type: "suggestion", sessionId, id: m.id, text: result?.text });
      return;
    }
    case "side": {
      try {
        const result = await api.action<{
          exchanges: import("../../core/side/types").SideExchange[];
        }>({ ...m, projectId });
        if (m.action !== "cancel")
          send({
            type: "sideResult",
            sessionId,
            id: m.id,
            exchanges: result.exchanges,
          });
      } catch (e) {
        send({ type: "sideResult", sessionId, id: m.id, error: describe(e) });
      }
      return;
    }
    case "sideHandoff": {
      const item = { id: crypto.randomUUID(), text: m.text };
      if (chat.busy) {
        try {
          await steer(chat, item);
          return;
        } catch (error) {
          if (!describe(error).includes("No active turn to steer")) {
            chat.queue.unshift(item);
            queue(chat);
            throw error;
          }
        }
      }
      return prompt(chat, item, true);
    }
    case "prompt":
      return prompt(chat, { ...m, id: crypto.randomUUID() });
    case "cancel":
      return api.cancel(projectId, sessionId);
    case "setConfigOption":
      return config(chat, m.configId, m.value);
    case "checkFileReferences":
      send({
        type: "fileReferencesChecked",
        requestId: m.requestId,
        hrefs: await api.action({
          type: "references",
          projectId,
          hrefs: m.hrefs,
        }),
      });
      return;
    case "pickFiles":
    case "resolveDropped": {
      const attachments =
        m.type === "pickFiles"
          ? await api.pickFiles()
          : await api.action<AttachmentInfo[]>({
              type: "drop",
              projectId,
              uris: m.uris,
            });
      send({ type: "attachments", sessionId, attachments });
      return;
    }
    case "activateTab":
      return activate(chat);
    case "closeTab":
      if (m.ifUnused) {
        if (!chat.unused || chat === active()) return;
        // Remove the tab before awaiting IPC so it cannot be reactivated.
        forget(sessionId);
        sync();
        await api.deleteSession(projectId, sessionId);
        return history();
      }
      return close(sessionId);
    case "closeOtherTabs":
      activate(chat);
      for (const id of [...tabs.keys()]) if (id !== sessionId) await close(id);
      return;
    case "retrySession":
      return open(owner(sessionId), sessionId, chat.title, true);
    case "forkChat": {
      const fork = await api.action<{ sessionId: string }>({
        type: "fork",
        ...keys(chat),
      });
      return open(owner(sessionId), fork.sessionId, chat.title + " (fork)");
    }
    case "queueEdit":
    case "queueDelete": {
      const item = chat.queue.find((i) => i.id === m.id);
      if (item && m.type === "queueEdit")
        send({
          type: "queueEditText",
          sessionId,
          text: item.text,
          attachments: item.attachments,
        });
      chat.queue = chat.queue.filter((i) => i.id !== m.id);
      queue(chat);
      return;
    }
    case "queueSendNow":
      return dequeue(chat, m.id);
    case "steerQueue":
      return dequeue(chat);
    case "revert": {
      if (
        await api.action<boolean>({
          type: "rewind",
          ...keys(chat),
          messageId: m.messageId,
        })
      ) {
        send({ type: "reverted", sessionId, messageId: m.messageId });
        await refreshEdits(chat);
      }
      return;
    }
    case "editAction": {
      if (m.action === "diff" && m.path && m.newText !== undefined) {
        setDiff({
          path: m.path,
          oldText: m.oldText ?? null,
          newText: m.newText,
        });
        return;
      }
      const files = await refreshEdits(chat);
      if (m.action === "diff") {
        const file = files.find((f) => f.path === m.path);
        if (file) setDiff(file);
        else if (m.path) await openLink(m.path);
        return;
      }
      const undo = m.action.startsWith("undo");
      if (
        undo &&
        !(await confirm(
          "Undo " + (m.path ? basename(m.path) : "all pending edits") + "?",
        ))
      )
        return;
      try {
        for (const file of files)
          if (!m.path || m.path === file.path)
            await api.resolveEdit(
              projectId,
              sessionId,
              file.path,
              undo ? "undo" : "keep",
            );
      } finally {
        await refreshEdits(chat);
      }
      return;
    }
    case "stopSubagent":
      await api.stopSubagent(projectId, sessionId, m.id);
      return;
    case "stopShellJob":
      try {
        await api.stopShellJob(projectId, sessionId, m.jobId);
        chat.jobs.delete(m.jobId);
      } finally {
        jobs(chat);
      }
      return;
    case "voice": {
      if (!m.enabled) {
        stopVoice();
        return;
      }
      if (voice || chat.pendingPermissions || (m.test && chat.busy))
        throw Error("Finish the current action before starting voice.");
      const generation = crypto.randomUUID();
      voice = { chat, generation, test: !!m.test };
      send({ type: "voice", active: true, text: "Starting voice…" });
      try {
        await api.action({
          type: "voice",
          ...keys(chat),
          action: "start",
          generation,
          test: m.test,
        });
      } catch (e) {
        if (voice?.generation === generation) stopVoice(describe(e));
      }
      return;
    }
    case "editMarkdown":
    case "refresh":
      if (state.planView)
        await openLink(state.planView.path, m.type === "editMarkdown");
      return;
    case "pickModel":
      setPicker("model");
      return;
    case "build":
      if (state.planView) {
        const text = "Implement this plan now: " + state.planView.path;
        await config(chat, "mode", "agent");
        activate(chat);
        await prompt(chat, { text, id: crypto.randomUUID() }, true);
      }
      return;
  }
}
window.addEventListener("hooman:request", (e) =>
  run(handle((e as CustomEvent<InboundMessage>).detail)),
);
window.addEventListener("beforeunload", () => stopVoice());
