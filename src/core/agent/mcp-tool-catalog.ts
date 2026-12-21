import type { Tool } from "@strands-agents/sdk";
import { MODE_IDS, type KnownSessionMode } from "../modes/schema.js";
import { isToolVisible } from "../state/tool-approvals.js";

export type ToolCatalogEntry = {
  name: string;
  description: string;
  server: string;
  readOnly: boolean;
  args: string[];
  modes: KnownSessionMode[];
  tool: Tool;
};

const VALID_TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

function buildToolModes(name: string, readOnly: boolean): KnownSessionMode[] {
  return MODE_IDS.filter((mode) =>
    isToolVisible(mode, name, readOnly ? { mcpReadOnlyHint: true } : undefined),
  );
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
    },
    server: string,
    readOnly: boolean,
  ): ToolCatalogEntry {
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
      args,
      modes: buildToolModes(tool.name, readOnly),
      tool,
    };
  }
}

function isActivatable(entry: ToolCatalogEntry, mode: string): boolean {
  return entry.modes.includes(mode as KnownSessionMode);
}
