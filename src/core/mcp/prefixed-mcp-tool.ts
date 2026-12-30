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

/**
 * Exposes MCP server tools to the model as `slugifiedServerKey__originalName`
 * while delegating execution to the stock SDK tool (correct wire name).
 */
export class PrefixedMcpTool extends Tool {
  readonly server: string;
  get wireName(): string {
    return this.inner.name;
  }
  name: string;
  description: string;
  toolSpec: ToolSpec;
  /** MCP `tools/list` field `annotations.readOnlyHint` when true (hint only; not a guarantee). */
  readonly mcpReadOnlyHint: boolean;

  public constructor(
    serverKey: string,
    private readonly inner: Tool,
    mcpReadOnlyHint = false,
  ) {
    super();
    this.server = serverKey;
    const prefix = mcpServerPrefix(serverKey);
    this.name = `${prefix}__${inner.name}`;
    this.description = `${inner.description} (MCP server: ${serverKey})`;
    this.mcpReadOnlyHint = mcpReadOnlyHint;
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
