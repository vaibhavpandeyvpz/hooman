import type { Tool } from "@strands-agents/sdk";
import {
  PrefixedMcpTool,
  type McpToolAnnotations,
} from "../mcp/prefixed-mcp-tool.js";
import {
  isKnownSessionMode,
  MODE_IDS,
  type KnownSessionMode,
} from "../modes/schema.js";
import {
  getToolVisibilityOptions,
  isToolVisible,
  type ToolVisibilityOptions,
} from "../state/tool-approvals.js";

export type ToolCatalogEntry = {
  name: string;
  description: string;
  server: string;
  readOnly: boolean;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  args: string[];
  modes: KnownSessionMode[];
  tool: Tool;
};

const VALID_TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;
const agentMcpToolCatalogs = new WeakMap<object, McpToolCatalog>();

export function registerAgentMcpToolCatalog(
  agent: object,
  catalog: McpToolCatalog,
): void {
  agentMcpToolCatalogs.set(agent, catalog);
}

export function getAgentMcpToolCatalog(
  agent: object | null | undefined,
): McpToolCatalog | undefined {
  return agent && typeof agent === "object"
    ? agentMcpToolCatalogs.get(agent)
    : undefined;
}

export function catalogEntryMatchesTool(
  entry: Partial<Pick<ToolCatalogEntry, "name" | "server" | "tool">>,
  tool: unknown,
  isSelectedTool = false,
): boolean {
  if (!tool) {
    return true;
  }
  if (entry.tool === tool) {
    return true;
  }
  if (isSelectedTool) {
    return false;
  }
  return (
    tool instanceof PrefixedMcpTool &&
    entry.tool instanceof PrefixedMcpTool &&
    typeof entry.name === "string" &&
    typeof entry.server === "string" &&
    tool.name === entry.name &&
    tool.server === entry.server
  );
}

export function getCatalogEntryVisibilityOptions(
  entry: Pick<
    ToolCatalogEntry,
    "readOnly" | "readOnlyHint" | "destructiveHint" | "modes" | "tool"
  >,
): ToolVisibilityOptions {
  const fromTool = getToolVisibilityOptions(entry.tool);
  const mcpDestructiveHint =
    entry.destructiveHint ?? fromTool?.mcpDestructiveHint;
  const mcpReadOnlyHint =
    entry.readOnlyHint ??
    (entry.readOnly
      ? true
      : entry.modes.every((mode) => mode === "agent") ||
          fromTool?.mcpReadOnlyHint === false
        ? false
        : undefined);
  return {
    isMcpTool: true,
    ...(typeof mcpReadOnlyHint === "boolean" ? { mcpReadOnlyHint } : {}),
    ...(typeof mcpDestructiveHint === "boolean" ? { mcpDestructiveHint } : {}),
  };
}

function buildToolModes(
  name: string,
  options: ToolVisibilityOptions,
): KnownSessionMode[] {
  return MODE_IDS.filter((mode) => isToolVisible(mode, name, options));
}

/**
 * Catalog of discovered MCP tools that are not exposed to the model until
 * activated via `activate_tools`. Activated tools are added to the agent's own
 * SDK tool registry by the tool-visibility plugin.
 */
export class McpToolCatalog {
  private readonly entries = new Map<string, ToolCatalogEntry>();

  /**
   * Replaces the whole catalog (used as MCP servers finish connecting in the
   * background). Entries with invalid or duplicate names are skipped.
   */
  replace(entries: ToolCatalogEntry[]): void {
    this.entries.clear();
    for (const entry of entries) {
      if (VALID_TOOL_NAME.test(entry.name) && !this.entries.has(entry.name)) {
        this.entries.set(entry.name, entry);
      }
    }
  }

  /** Entry by name regardless of session mode. */
  get(name: string): ToolCatalogEntry | undefined {
    return this.entries.get(name);
  }

  /** Entries that can be activated in `mode`. */
  list(mode: string): ToolCatalogEntry[] {
    return [...this.entries.values()].filter((entry) =>
      isActivatable(entry, mode),
    );
  }

  /** Entry by name when it can be activated in `mode`. */
  activatable(name: string, mode: string): ToolCatalogEntry | undefined {
    const entry = this.entries.get(name);
    return entry && isActivatable(entry, mode) ? entry : undefined;
  }

  static buildEntry(
    tool: Tool & {
      name: string;
      description: string;
      toolSpec: { inputSchema?: unknown };
      mcpReadOnlyHint?: boolean;
      mcpDestructiveHint?: boolean;
    },
    server: string,
    annotations?: boolean | McpToolAnnotations,
  ): ToolCatalogEntry {
    const fromTool =
      annotations === undefined ? getToolVisibilityOptions(tool) : undefined;
    const rawReadOnlyHint =
      typeof annotations === "boolean"
        ? annotations
        : annotations !== undefined
          ? annotations.readOnlyHint
          : (tool.mcpReadOnlyHint ?? fromTool?.mcpReadOnlyHint);
    const rawDestructiveHint =
      typeof annotations === "boolean"
        ? undefined
        : annotations !== undefined
          ? annotations.destructiveHint
          : (tool.mcpDestructiveHint ?? fromTool?.mcpDestructiveHint);
    const readOnlyHint =
      typeof rawReadOnlyHint === "boolean" ? rawReadOnlyHint : undefined;
    const destructiveHint =
      typeof rawDestructiveHint === "boolean" ? rawDestructiveHint : undefined;
    const readOnly = readOnlyHint === true && destructiveHint !== true;
    const visibilityOptions: ToolVisibilityOptions = {
      isMcpTool: true,
      ...(readOnlyHint !== undefined ? { mcpReadOnlyHint: readOnlyHint } : {}),
      ...(destructiveHint !== undefined
        ? { mcpDestructiveHint: destructiveHint }
        : {}),
    };
    const args = Object.keys(
      (
        tool.toolSpec.inputSchema as
          { properties?: Record<string, unknown> } | undefined
      )?.properties ?? {},
    );
    return {
      name: tool.name,
      description: tool.description,
      server,
      readOnly,
      ...(readOnlyHint !== undefined ? { readOnlyHint } : {}),
      ...(destructiveHint !== undefined ? { destructiveHint } : {}),
      args,
      modes: buildToolModes(tool.name, visibilityOptions),
      tool,
    };
  }
}

function isActivatable(entry: ToolCatalogEntry, mode: string): boolean {
  if (isKnownSessionMode(mode)) {
    return entry.modes.includes(mode);
  }
  return isToolVisible(
    mode,
    entry.name,
    getCatalogEntryVisibilityOptions(entry),
  );
}
