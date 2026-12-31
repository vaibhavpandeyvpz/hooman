import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  lstatSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { suggestionModes } from "../../core/suggestions/settings.js";
import { z } from "zod";
import { VoiceOptionsSchema } from "../../core/voice/types.js";
import { TranscriptionSchema } from "../../core/transcription/types.js";
import * as doc from "../../vscode/src/settings-document.js";
import {
  SETTINGS_PROVIDER_TYPES,
  SEARCH_PROVIDERS,
  PROVIDER_FIELD_DEFINITIONS,
} from "../../vscode/src/shared/settings.js";
import {
  promptToggleRequest,
  toolToggleRequest,
} from "../shared/ipc-contract.js";

const named = z.object({ name: z.string().min(1) });
const entry = z.object({
  originalName: z.string().optional(),
  fields: z.record(z.string(), z.string()),
});
const common = z.object({ type: z.enum(["refresh", "openRaw"]) });
const configAction = z.union([
  common,
  z.object({
    type: z.literal("saveGeneral"),
    appName: z.string(),
    reasoning: z.enum(["collapsed", "full"]),
    suggestions: z.enum(suggestionModes).optional(),
    compactionRatio: z.string(),
    compactionKeep: z.string(),
  }),
  promptToggleRequest.extend({ type: z.literal("setPromptToggle") }),
  toolToggleRequest.extend({ type: z.literal("setToolToggle") }),
  z.object({ type: z.literal("saveVoice"), voice: VoiceOptionsSchema }),
  z.object({
    type: z.literal("saveTranscriptions"),
    originalName: z.string().optional(),
    transcriptions: z.array(TranscriptionSchema),
  }),
  z.object({
    type: z.literal("saveSearch"),
    enabled: z.boolean(),
    provider: z.enum(SEARCH_PROVIDERS),
    apiKey: z.string(),
    baseURL: z.string().optional(),
    tool: z.string().optional(),
  }),
  entry.extend({
    type: z.literal("saveProvider"),
    providerType: z.enum(SETTINGS_PROVIDER_TYPES),
  }),
  entry.extend({ type: z.literal("saveLlm") }),
  named.extend({
    type: z.enum(["deleteLlm", "deleteProvider", "setDefaultLlm"]),
  }),
]);
const mcpAction = z.union([
  common,
  entry.extend({
    type: z.literal("saveServer"),
    transportType: z.enum(["stdio", "sse", "streamable-http"]),
  }),
  named.extend({
    type: z.enum(["deleteServer", "testServer", "authenticate", "logout"]),
  }),
]);

const mask = "••••••••";
const sensitive = new Set([
  "headers",
  "env",
  "apiKey",
  "clientSecret",
  "credentials",
  "accessToken",
  "token",
  "password",
  ...Object.values(PROVIDER_FIELD_DEFINITIONS)
    .flat()
    .filter((f) => f.sensitive)
    .map((f) => f.key),
]);
// Keep stored credentials in the main process. Only restore masked fields
// against the same entry in the latest file, including after a rename.
function redact<T>(data: T): T {
  return JSON.parse(
    JSON.stringify(data, (key, value) => {
      if ((key === "headers" || key === "env") && value) {
        const record = typeof value === "string" ? JSON.parse(value) : value;
        const safe = Object.fromEntries(
          Object.keys(record).map((k) => [k, mask]),
        );
        return typeof value === "string" ? JSON.stringify(safe) : safe;
      }
      return sensitive.has(key) && value ? mask : value;
    }),
  );
}
function restore<T>(data: T, prior: unknown): T {
  if (data === mask) {
    if (!prior) throw Error("Please enter a value for the protected field.");
    return prior as T;
  }
  if (!data || typeof data !== "object") return data;
  const copy: T = { ...data };
  for (const key of Object.keys(data) as (keyof T)[]) {
    const previous = (prior as T | undefined)?.[key];
    const value = copy[key];
    if (
      (key === "headers" || key === "env") &&
      typeof value === "string" &&
      value.includes(mask)
    ) {
      const fields = JSON.parse(value) as Record<string, string>;
      const old =
        typeof previous === "string" && previous ? JSON.parse(previous) : {};
      for (const k of Object.keys(fields))
        if (fields[k] === mask) {
          if (!Object.hasOwn(old, k))
            throw Error("Please enter a value for " + k);
          fields[k] = old[k];
        }
      copy[key] = JSON.stringify(fields) as T[keyof T];
    } else copy[key] = restore(value, previous);
  }
  return copy;
}

export function updateConfig(text: string, raw: unknown, project = false) {
  const a = configAction.parse(raw);
  if (project && (a.type === "saveVoice" || a.type === "saveTranscriptions"))
    throw Error("Edit voice settings in the global configuration.");
  const prior = doc.loadConfigState(doc.homeConfigPath(), text);
  switch (a.type) {
    case "saveGeneral":
      return doc.saveConfigGeneral(text, a);
    case "setPromptToggle":
      return doc.saveConfigPromptToggle(text, a.key, a.value);
    case "setToolToggle":
      return doc.saveConfigToolToggle(text, a.key, a.value);
    case "saveVoice":
      return doc.saveConfigVoice(text, a.voice);
    case "saveTranscriptions":
      return doc.saveConfigTranscriptions(
        text,
        a.transcriptions.map((row) =>
          restore(
            row,
            prior.transcriptions.find(
              (p) => p.name === row.name && p.provider === row.provider,
            ) ??
              prior.transcriptions.find(
                (p) =>
                  p.name === a.originalName &&
                  p.provider === row.provider &&
                  !a.transcriptions.some((t) => t.name === p.name),
              ),
          ),
        ),
      );
    case "saveSearch":
      return doc.saveConfigSearch(text, restore(a, prior.search[a.provider]));
    case "saveProvider":
      return doc.saveConfigProvider(
        text,
        a.originalName,
        a.providerType,
        restore(
          a.fields,
          prior.providers.find(
            (p) => p.name === a.originalName && p.provider === a.providerType,
          )?.fields,
        ),
      );
    case "saveLlm":
      return doc.saveConfigLlm(text, a.originalName, a.fields);
    case "deleteLlm":
      return doc.deleteConfigLlm(text, a.name);
    case "deleteProvider":
      return doc.deleteConfigProvider(text, a.name);
    case "setDefaultLlm":
      return doc.setDefaultConfigLlm(text, a.name);
    default:
      return text;
  }
}

export function settingsDocument(
  kind: "config" | "mcp",
  cwd: string,
  project: boolean,
  raw: unknown,
) {
  const config = kind === "config";
  const file = project
    ? join(cwd, ".hooman", kind + ".json")
    : config
      ? doc.homeConfigPath()
      : doc.homeMcpPath();
  if (
    project &&
    ((existsSync(dirname(file)) && lstatSync(dirname(file)).isSymbolicLink()) ||
      (existsSync(file) && !lstatSync(file).isFile()))
  )
    throw Error("A regular project file is required.");
  const before = existsSync(file)
    ? readFileSync(file, "utf8")
    : config
      ? "{}"
      : doc.defaultMcpScaffold();
  let text = before;
  if (config) text = updateConfig(text, raw, project);
  else {
    const a = mcpAction.parse(raw);
    const { servers, restriction } = doc.loadMcpDocument(file, text, cwd);
    if (a.type === "saveServer")
      text = doc.saveMcpServer(
        text,
        a.originalName,
        a.transportType,
        restore(
          a.fields,
          servers.find((s) => s.name === a.originalName)?.fields,
        ),
      );
    if (a.type === "deleteServer") text = doc.deleteMcpServer(text, a.name);
    if (
      a.type === "logout" ||
      a.type === "authenticate" ||
      a.type === "testServer"
    ) {
      if (restriction) throw Error(restriction);
      const server = servers.find((s) => s.name === a.name);
      if (!server || server.name.startsWith("-"))
        throw Error("Invalid server.");
      if (a.type === "logout")
        doc.logoutMcpServer(server.name, server.transport);
    }
  }
  const state = config
    ? doc.loadConfigState(file, text)
    : doc.loadMcpDocument(file, text, cwd);
  if (
    text !== before ||
    (!existsSync(file) && common.safeParse(raw).data?.type === "openRaw")
  ) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { mode: 0o600 });
  }
  return redact(state);
}
