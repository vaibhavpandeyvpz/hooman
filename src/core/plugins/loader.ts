import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Skill } from "@strands-agents/sdk/vended-plugins/skills";
import type { NamedMcpTransport } from "../mcp/config.js";
import {
  HOOMAN_NAMESPACE,
  McpTransportSchema,
  mcpServerEntries,
  mcpOAuth,
  type McpTransport,
} from "../mcp/types.js";
import { hookEvents, type HookEventName } from "../agent/hook-config.js";
import {
  parseSubagentMarkdown,
  type SubagentSource,
} from "../subagents/registry.js";
import manifest from "./schemas/plugin.schema.json" with { type: "json" };
import hooks from "./schemas/hooks.schema.json" with { type: "json" };

type Manifest = {
  name: string;
  version?: string;
  displayName?: string;
  description?: string;
};
type Executable = { command: string; args?: string[] };
export type PluginHandler = {
  plugin: string;
  event: HookEventName;
  root: string;
  command: string;
  args: string[];
  env: Record<string, string>;
};
export type Plugin = {
  manifest: Manifest;
  skills: Skill[];
  subagents: SubagentSource[];
  servers: NamedMcpTransport[];
  handlers: PluginHandler[];
  diagnostics: string[];
};

// Compile once, from the bundled schemas. Never resolve a package-supplied URL.
const ajv = new Ajv2020({ ownProperties: true });
const validManifest = ajv.compile<Manifest>(manifest);
ajv.addSchema(hooks);
const validHandler = ajv.compile<Executable>({
  $ref: hooks.$id + "#/$defs/handler",
});

export function contained(root: string, path: string): string {
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep))
    throw Error("Path escapes its root");
  return path;
}

function checked(root: string, path: string): string {
  return contained(root, realpathSync(contained(root, path)));
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(root: string, file: string) {
  const path = checked(root, join(root, file));
  if (!statSync(path).isFile()) throw Error("Expected a regular file");
  return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
}

function read(root: string, file: string) {
  const json: unknown = JSON.parse(readText(root, file));
  if (!object(json)) throw Error("Expected a JSON object");
  return json;
}

function config(root: string, file: string, id: string, key: string) {
  const json = read(root, file);
  const entries = json[key];
  if (json.$schema !== id || !object(entries) || Object.keys(json).length !== 2)
    throw Error(`Expected $schema "${id}" and ${key} only`);
  return entries;
}

function executable(root: string, command: string) {
  if (command.includes("\0")) throw Error("Invalid executable");
  if (command.startsWith("./")) {
    const path = checked(root, resolve(root, command));
    if (!statSync(path).isFile()) throw Error("Expected an executable file");
    return path;
  }
  if (!/^[^\s/\\:]+$/.test(command) || command === "." || command === "..")
    throw Error("Expected a bare executable or ./path");
  return command;
}

// Model-visible identifiers must survive both skill validation and MCP slugification.
function qualified(plugin: string, name: string, max: number) {
  const id = plugin + "-" + name;
  const slug = id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+$/, "");
  if (slug === id && slug.length <= max) return slug;
  const hash = createHash("sha256")
    .update(JSON.stringify([plugin, name]))
    .digest("hex")
    .slice(0, 10);
  return slug.slice(0, max - 11).replace(/-+$/, "") + "-" + hash;
}

export function loadPlugin(
  directory: string,
  installation?: { dataDirectory: string; activate: boolean },
): Plugin {
  const root = realpathSync(directory);
  const files = readdirSync(root);
  if (!files.includes("plugin.json"))
    throw Error("Missing plugin.json at plugin root.");
  const raw = read(root, "plugin.json");
  const diagnostics: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!Object.hasOwn(manifest.properties, key)) {
      diagnostics.push(`plugin.json: ignoring unknown field ${key}`);
      delete raw[key];
    }
  }
  if (!validManifest(raw))
    throw Error("plugin.json: " + ajv.errorsText(validManifest.errors));
  const plugin: Plugin = {
    manifest: raw,
    skills: [],
    subagents: [],
    servers: [],
    handlers: [],
    diagnostics,
  };
  const name = raw.name;
  const env = {
    PLUGIN_ROOT: root,
    PLUGIN_DATA: installation
      ? resolve(installation.dataDirectory)
      : join(root, ".plugin-data"),
  };
  function prepareData() {
    if (installation?.activate) {
      mkdirSync(env.PLUGIN_DATA, { recursive: true });
      if (lstatSync(env.PLUGIN_DATA).isSymbolicLink())
        throw Error("Invalid plugin data directory");
      env.PLUGIN_DATA = realpathSync(env.PLUGIN_DATA);
    }
  }
  const expand = (value: string) =>
    value.replace(
      /\$\{(PLUGIN_ROOT|PLUGIN_DATA)\}/g,
      (_, key: keyof typeof env) => env[key],
    );
  function attempt(label: string, fn: () => void) {
    try {
      fn();
    } catch (error) {
      diagnostics.push(
        `${label}: ${error instanceof Error ? error.message : "invalid component"}`,
      );
    }
  }
  if (files.includes("skills"))
    attempt("skills", () => {
      const dir = checked(root, join(root, "skills"));
      for (const folder of readdirSync(dir).sort())
        attempt(`skills/${folder}`, () => {
          const path = checked(root, join(dir, folder));
          if (
            !statSync(path).isDirectory() ||
            !readdirSync(path).includes("SKILL.md")
          )
            return;
          const file = checked(root, join(path, "SKILL.md"));
          if (!statSync(file).isFile())
            throw Error("Expected a regular SKILL.md");
          const skill = Skill.fromContent(readFileSync(file, "utf8"), {
            path,
            strict: true,
          });
          if (
            skill.name !== folder ||
            !skill.description.trim() ||
            [...skill.description].length > 1024 ||
            (skill.compatibility !== undefined &&
              (!skill.compatibility.trim() ||
                [...skill.compatibility].length > 500)) ||
            Object.values(skill.metadata ?? {}).some(
              (v) => typeof v !== "string",
            )
          )
            throw Error("Invalid skill frontmatter");
          plugin.skills.push(
            new Skill({ ...skill, name: qualified(name, skill.name, 64) }),
          );
        });
    });
  if (files.includes(HOOMAN_NAMESPACE))
    attempt(HOOMAN_NAMESPACE, () => {
      const namespace = checked(root, join(root, HOOMAN_NAMESPACE));
      if (!readdirSync(namespace).includes("agents")) return;
      const dir = checked(root, join(namespace, "agents"));
      for (const file of readdirSync(dir).sort()) {
        if (!file.endsWith(".md")) continue;
        const promptPath = `${HOOMAN_NAMESPACE}/agents/${file}`;
        attempt(promptPath, () => {
          const source = parseSubagentMarkdown(
            file,
            readText(root, promptPath),
          );
          // Neither plugin names nor Markdown stems can contain a colon.
          plugin.subagents.push({
            ...source,
            id: `${name}:${source.id}`,
            promptPath,
          });
        });
      }
    });
  if (files.includes("mcp.json"))
    attempt("mcp.json", () => {
      for (const [id, raw] of mcpServerEntries(read(root, "mcp.json")))
        attempt(`mcp.json/${id}`, () => {
          const server = McpTransportSchema.parse(raw);
          let transport: McpTransport;
          if (server.type === "stdio") {
            prepareData();
            const command = executable(root, server.command);
            const extra = Object.fromEntries(
              Object.entries(server.env ?? {}).map(([key, value]) => {
                // The SDK inherits uppercase keys on Windows. Overlay those
                // exact keys so Node cannot pick the inherited value instead.
                return [
                  process.platform === "win32" ? key.toUpperCase() : key,
                  expand(value),
                ];
              }),
            );
            const cwd = server.cwd ?? "./";
            const inData = /^\$\{PLUGIN_DATA\}(?:\/|$)/.test(cwd);
            const base = inData ? env.PLUGIN_DATA : root;
            const target = contained(base, resolve(root, expand(cwd)));
            if (!inData || installation?.activate) {
              if (!statSync(checked(base, target)).isDirectory())
                throw Error("Expected a working directory");
            }
            transport = {
              ...server,
              command,
              args: server.args?.map(expand),
              env: { ...extra, ...env },
              cwd: target,
            };
          } else {
            if (server.type === "sse")
              throw Error("Unsupported transport: sse");
            const oauth = mcpOAuth(server);
            if (
              [oauth?.clientId, oauth?.clientSecret].some((value) =>
                value?.includes("${secret:"),
              )
            )
              throw Error(
                "Plugin OAuth credentials cannot reference Hooman secrets",
              );
            transport = server;
          }
          plugin.servers.push({
            name: qualified(name, id, 32),
            transport,
            plugin: name,
          });
        });
    });
  if (files.includes("hooks.json"))
    attempt("hooks.json", () => {
      const entries = config(root, "hooks.json", hooks.$id, "hooks");
      for (const [event, handlers] of Object.entries(entries)) {
        const key = hookEvents.find((item) => item === event);
        if (!key || !Array.isArray(handlers) || !handlers.length) {
          diagnostics.push(
            `hooks.json/${event}: unknown event or empty handler list`,
          );
          continue;
        }
        handlers.forEach((handler, index) =>
          attempt(`hooks.json/${event}/${index}`, () => {
            if (!validHandler(handler))
              throw Error(ajv.errorsText(validHandler.errors));
            prepareData();
            plugin.handlers.push({
              plugin: name,
              event: key,
              root,
              command: executable(root, handler.command),
              args: (handler.args ?? []).map(expand),
              env,
            });
          }),
        );
      }
    });
  return plugin;
}
