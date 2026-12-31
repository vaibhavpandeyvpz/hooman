import { validateHeaderName, validateHeaderValue } from "node:http";
import { isIPv4 } from "node:net";
import { Ajv2020 } from "ajv/dist/2020.js";
import { z } from "zod";
import { HOOMAN_NAMESPACE } from "../plugins/constants.js";
import mcp from "../plugins/schemas/mcp.schema.json" with { type: "json" };
import { McpOAuthConfigSchema, type McpOAuthConfig } from "./oauth/types.js";

export type McpExtensions = Record<string, Record<string, unknown>> & {
  [HOOMAN_NAMESPACE]?: Record<string, unknown> & { oauth?: McpOAuthConfig };
};

export type Stdio = {
  type: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  extensions?: McpExtensions;
};

type Remote = {
  url: string;
  headers?: Record<string, string>;
  extensions?: McpExtensions;
};
export type StreamableHttp = Remote & { type: "streamable-http" };
export type Sse = Remote & { type: "sse" };
export type McpTransport = Stdio | StreamableHttp | Sse;
export type McpServersFile = {
  $schema: string;
  mcpServers: Record<string, McpTransport>;
};

// The MCP SDK merges requestInit last. Plugins must leave protocol and
// framing headers to the client, even when using Hooman credential fields.
export const managedMcpHeader =
  /^(host|content-length|content-type|accept|transfer-encoding|mcp-session-id|mcp-protocol-version)$/i;

export function mcpOAuth(transport?: McpTransport) {
  return transport?.extensions?.[HOOMAN_NAMESPACE]?.oauth;
}

// Editors own only the OAuth fields they display. Keep all other extension data.
export function editMcpExtensions(
  previous?: McpTransport,
  oauth?: McpOAuthConfig,
): McpExtensions | undefined {
  const extensions = { ...previous?.extensions };
  const hooman = { ...extensions[HOOMAN_NAMESPACE] };
  if (oauth) {
    const clientMetadataUrl = hooman.oauth?.clientMetadataUrl;
    hooman.oauth = clientMetadataUrl ? { clientMetadataUrl, ...oauth } : oauth;
  } else {
    delete hooman.oauth;
  }
  if (Object.keys(hooman).length) extensions[HOOMAN_NAMESPACE] = hooman;
  else delete extensions[HOOMAN_NAMESPACE];
  return Object.keys(extensions).length ? extensions : undefined;
}

// Validate the envelope separately so a plugin can report a bad entry and
// still load its siblings. Both checks come from the bundled official schema.
const ajv = new Ajv2020({ ownProperties: true }).addSchema(mcp);
const validEnvelope = ajv.compile<{ mcpServers: Record<string, unknown> }>({
  type: mcp.type,
  properties: {
    ...mcp.properties,
    mcpServers: { type: mcp.properties.mcpServers.type },
  },
  required: mcp.required,
  additionalProperties: mcp.additionalProperties,
});
const validServer = ajv.compile<McpTransport>({
  $ref: mcp.$id + "#/$defs/server",
});

function validateRemote(url: string, headers: Record<string, string> = {}) {
  const parsed = new URL(url);
  // URL normalizes shorthand, encoded hosts and non-decimal IPv4 addresses.
  // Only allow HTTP for an explicit loopback literal or localhost.
  const authority = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1];
  const host = authority?.replace(/:\d*$/, "").toLowerCase();
  const loopback =
    host === "localhost" ||
    (host?.startsWith("[") && parsed.hostname === "[::1]") ||
    (host?.startsWith("127.") && isIPv4(host));
  if (
    !authority ||
    authority.includes("@") ||
    /[\s\\#]/.test(url) ||
    parsed.username ||
    parsed.password ||
    (parsed.protocol !== "https:" && !loopback)
  )
    throw Error(
      "Expected HTTPS (HTTP on loopback only) without user info or fragment",
    );
  const names = new Set<string>();
  for (const [key, value] of Object.entries(headers)) {
    validateHeaderName(key);
    validateHeaderValue(key, value);
    const lower = key.toLowerCase();
    if (names.has(lower)) throw Error("Duplicate HTTP header");
    names.add(lower);
  }
}

export const McpTransportSchema = z.unknown().transform((value, ctx) => {
  if (!validServer(value)) {
    ctx.addIssue({
      code: "custom",
      message: ajv.errorsText(validServer.errors),
    });
    return z.NEVER;
  }
  try {
    const oauth = mcpOAuth(value);
    if (oauth !== undefined) {
      if (value.type === "stdio")
        throw Error("OAuth requires a remote MCP transport");
      McpOAuthConfigSchema.parse(oauth);
    }
    if (value.type !== "stdio") validateRemote(value.url, value.headers);
    else {
      for (const key of Object.keys(value.env ?? {})) {
        if (
          !key ||
          /[=\0]/.test(key) ||
          (process.platform === "win32" &&
            /^(PLUGIN_ROOT|PLUGIN_DATA)$/i.test(key))
        )
          throw Error("Invalid or reserved environment key");
      }
    }
    return value;
  } catch (error) {
    ctx.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : String(error),
    });
    return z.NEVER;
  }
});

export const StdioSchema = McpTransportSchema.refine(
  (v): v is Stdio => v.type === "stdio",
);
export const StreamableHttpSchema = McpTransportSchema.refine(
  (v): v is StreamableHttp => v.type === "streamable-http",
);
export const SseSchema = McpTransportSchema.refine(
  (v): v is Sse => v.type === "sse",
);

export function emptyMcpFile(): McpServersFile {
  return { $schema: mcp.$id, mcpServers: {} };
}

export function mcpServerEntries(input: unknown) {
  if (!validEnvelope(input))
    throw Error(
      `Expected $schema "${mcp.$id}" and mcpServers only. ${ajv.errorsText(validEnvelope.errors)}`,
    );
  return Object.entries(input.mcpServers);
}

export function parseMcpFile(input: unknown): McpServersFile {
  const mcpServers = Object.fromEntries(
    mcpServerEntries(input).map(([name, raw]) => {
      const result = McpTransportSchema.safeParse(raw);
      if (!result.success)
        throw Error(`Invalid MCP server "${name}": ${result.error.message}`);
      const server = result.data;
      if (server.type === "stdio" && server.cwd && !server.cwd.startsWith("./"))
        throw Error(
          `MCP server "${name}" requires a ./ working directory outside a plugin`,
        );
      return [name, server];
    }),
  );
  return { $schema: mcp.$id, mcpServers };
}
