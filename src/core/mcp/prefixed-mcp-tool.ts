import {
  Tool,
  type ToolContext,
  type ToolSpec,
  type ToolStreamGenerator,
} from "@strands-agents/sdk";
import slugify from "slugify";

export function mcpServerPrefix(serverKey: string): string {
  const slug = slugify(serverKey, {
    replacement: "_",
    lower: true,
    strict: true,
  });
  return slug.length > 0 ? slug : "mcp";
}

export type McpToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
};

/**
 * Exposes MCP server tools to the model as `slugifiedServerKey__originalName`
 * while delegating execution to the stock SDK tool (correct wire name).
 */
export class PrefixedMcpTool extends Tool {
  readonly isMcpTool = true as const;
  readonly server: string;
  name: string;
  description: string;
  toolSpec: ToolSpec;
  /**
   * MCP `tools/list` `annotations.readOnlyHint` (`true`, `false`, or
   * `undefined` when omitted by the server). Hint only; not a guarantee.
   */
  readonly mcpReadOnlyHint: boolean | undefined;
  /**
   * MCP `tools/list` `annotations.destructiveHint` (`true`, `false`, or
   * `undefined` when omitted by the server). Hint only; not a guarantee.
   */
  readonly mcpDestructiveHint: boolean | undefined;

  public constructor(
    serverKey: string,
    private readonly inner: Tool,
    annotations?: boolean | McpToolAnnotations,
  ) {
    super();
    this.server = serverKey;
    const prefix = mcpServerPrefix(serverKey);
    this.name = `${prefix}__${inner.name}`;
    this.description = `${inner.description} (MCP server: ${serverKey})`;
    if (typeof annotations === "boolean") {
      this.mcpReadOnlyHint = annotations;
      this.mcpDestructiveHint = undefined;
    } else if (annotations !== undefined) {
      this.mcpReadOnlyHint =
        typeof annotations.readOnlyHint === "boolean"
          ? annotations.readOnlyHint
          : undefined;
      this.mcpDestructiveHint =
        typeof annotations.destructiveHint === "boolean"
          ? annotations.destructiveHint
          : undefined;
    } else {
      const innerAnnotations = (
        inner.toolSpec as { annotations?: McpToolAnnotations } | undefined
      )?.annotations;
      this.mcpReadOnlyHint =
        typeof innerAnnotations?.readOnlyHint === "boolean"
          ? innerAnnotations.readOnlyHint
          : undefined;
      this.mcpDestructiveHint =
        typeof innerAnnotations?.destructiveHint === "boolean"
          ? innerAnnotations.destructiveHint
          : undefined;
    }
    this.toolSpec = {
      ...inner.toolSpec,
      name: this.name,
      description: this.description,
    };
  }

  stream(toolContext: ToolContext): ToolStreamGenerator {
    return this.inner.stream(toolContext);
  }
}
