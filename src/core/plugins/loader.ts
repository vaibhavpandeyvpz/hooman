import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Skill } from "@strands-agents/sdk/vended-plugins/skills";
import type { NamedMcpTransport } from "../mcp/config.js";
import {
  McpTransportSchema,
  mcpServerEntries,
  mcpOAuth,
  managedMcpHeader,
  type McpTransport,
} from "../mcp/types.js";
import { parseHookHandlers, type HookHandler } from "../agent/hook-config.js";
import { HOOMAN_NAMESPACE } from "./constants.js";
import { checked, contained, executable } from "./paths.js";
import {
  parseSubagentMarkdown,
  type SubagentSource,
} from "../subagents/registry.js";
import manifest from "./schemas/plugin.schema.json" with { type: "json" };

type Manifest = {
  name: string;
  version?: string;
  displayName?: string;
  description?: string;
};
export type Plugin = {
  manifest: Manifest;
  skills: Skill[];
  subagents: SubagentSource[];
  servers: NamedMcpTransport[];
  handlers: HookHandler[];
  diagnostics: string[];
};

// Compile once, from the bundled schemas. Never resolve a package-supplied URL.
const ajv = new Ajv2020({ ownProperties: true });
const validManifest = ajv.compile<Manifest>(manifest);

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

// Agent Plugins §7.2 and §9.2 keep portable headers and unknown placeholders
// literal. Only Hooman's namespaced fields opt into vault interpolation.
function pluginCredentials(
  server: McpTransport,
): Record<string, string> | undefined {
  const extension = server.extensions?.[HOOMAN_NAMESPACE];
  if (!extension) return;
  const stdio = server.type === "stdio";
  if (extension[stdio ? "headers" : "env"] !== undefined)
    throw Error("Credential fields must match the MCP transport");
  const field = stdio ? "env" : "headers";
  if (extension[field] === undefined) return;
  // Reuse the portable validation for map types, reserved keys and HTTP syntax.
  const checked = McpTransportSchema.parse({
    ...server,
    [field]: extension[field],
  });
  const values = checked.type === "stdio" ? checked.env : checked.headers;
  const normalize = (key: string) =>
    stdio && process.platform !== "win32" ? key : key.toUpperCase();
  const used = new Set(
    Object.keys((stdio ? server.env : server.headers) ?? {}).map(normalize),
  );
  return Object.fromEntries(
    Object.entries(values ?? {}).map(([key, value]) => {
      const normalized = normalize(key);
      if (used.has(normalized)) throw Error("Duplicate MCP credential field");
      used.add(normalized);
      if (
        !stdio &&
        (managedMcpHeader.test(key) ||
          (normalized === "AUTHORIZATION" && mcpOAuth(server)))
      )
        throw Error("Credential header conflicts with a client-managed header");
      if (!value.includes("${secret:"))
        throw Error(
          "Expected a secret reference in the Hooman credential field",
        );
      return [stdio ? normalized : key, value];
    }),
  );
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
            transport = server;
          }
          plugin.servers.push({
            name: qualified(name, id, 32),
            transport,
            plugin: name,
            pluginCredentials: pluginCredentials(server),
          });
        });
    });
  if (files.includes("hooks.json"))
    attempt("hooks.json", () => {
      plugin.handlers = parseHookHandlers(
        read(root, "hooks.json"),
        root,
        (message) => diagnostics.push(`hooks.json/${message}`),
        { name, env, prepareData, expand },
      );
    });
  return plugin;
}
