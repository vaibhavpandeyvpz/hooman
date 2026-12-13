import {
  BeforeModelCallEvent,
  InterventionActions,
  InterventionHandler,
  InvokeModelStage,
  ToolValidationError,
  type BeforeToolCallEvent,
  type LocalAgent,
  type OnError,
  type Plugin,
  type Tool,
} from "@strands-agents/sdk";
import { getActiveMcpToolNames } from "../state/active-mcp-tools.js";
import { getModeState } from "../state/session-mode.js";
import {
  getToolVisibilityOptions,
  isToolVisible,
} from "../state/tool-approvals.js";
import {
  catalogEntryMatchesTool,
  getAgentMcpToolCatalog,
  getCatalogEntryVisibilityOptions,
  registerAgentMcpToolCatalog,
  type McpToolCatalog,
} from "./mcp-tool-catalog.js";

function isVisibleInMode(
  mode: string,
  name: string,
  tool: Tool | undefined,
  catalog?: McpToolCatalog,
  isSelectedTool = false,
): boolean {
  const entry = catalog?.get(name);
  const options =
    entry && catalogEntryMatchesTool(entry, tool, isSelectedTool)
      ? getCatalogEntryVisibilityOptions(entry)
      : getToolVisibilityOptions(tool);
  return isToolVisible(mode, name, options);
}

/**
 * Mirrors the session's activated MCP tools into the agent's SDK tool
 * registry: adds newly activated tools, swaps in fresh instances after an MCP
 * catalog refresh, and removes tools that are no longer active or discovered.
 * Names already taken by another tool are left alone.
 */
function syncActivatedMcpTools(
  agent: LocalAgent,
  catalog: McpToolCatalog,
  added: Map<string, Tool>,
): void {
  const registry = agent.toolRegistry;
  const desired = new Map<string, Tool>();
  for (const name of getActiveMcpToolNames(agent)) {
    const entry = catalog.get(name);
    if (entry) {
      desired.set(name, entry.tool);
    }
  }
  for (const [name, tool] of added) {
    if (desired.get(name) === tool) {
      continue;
    }
    if (registry.get(name) === tool) {
      registry.remove(name);
    }
    added.delete(name);
  }
  for (const [name, tool] of desired) {
    if (added.has(name) || registry.get(name)) {
      continue;
    }
    try {
      registry.add(tool);
      added.set(name, tool);
    } catch (error) {
      if (!(error instanceof ToolValidationError)) {
        throw error;
      }
    }
  }
}

/**
 * Session-mode tool visibility on top of the SDK's own tool registry:
 *
 * - before each model call, activated MCP tools are synced into the registry;
 * - the model only sees tool specs visible in the current session mode.
 *
 * Calls to tools hidden in the current mode are denied separately by
 * {@link ToolVisibilityIntervention}.
 */
export function createToolVisibilityPlugin(catalog: McpToolCatalog): Plugin {
  return {
    name: "hooman:tool-visibility",
    initAgent(agent: LocalAgent): void {
      registerAgentMcpToolCatalog(agent, catalog);
      const added = new Map<string, Tool>();
      agent.addHook(BeforeModelCallEvent, () => {
        syncActivatedMcpTools(agent, catalog, added);
      });
      agent.addMiddleware(InvokeModelStage.Input, (context) => {
        const { mode } = getModeState(agent);
        return {
          ...context,
          toolSpecs: context.toolSpecs.filter((spec) =>
            isVisibleInMode(
              mode,
              spec.name,
              agent.toolRegistry.get(spec.name),
              catalog,
            ),
          ),
        };
      });
    },
  };
}

/**
 * Denies calls to tools hidden in the current session mode. Register before
 * {@link HoomanToolApprovalIntervention} so hidden tools never prompt.
 */
export class ToolVisibilityIntervention extends InterventionHandler {
  public readonly name = "hooman:tool-visibility";
  public override readonly onError: OnError = "deny";

  public constructor(private readonly catalog?: McpToolCatalog) {
    super();
  }

  public override beforeToolCall(
    event: BeforeToolCallEvent,
  ):
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny> {
    const requestedName = event.toolUse.name;
    const registry = (
      event.agent as unknown as {
        toolRegistry?: { get?: (name: string) => Tool | undefined };
      }
    ).toolRegistry;
    const hasLiveRegistry =
      Boolean(registry) && typeof registry?.get === "function";
    const isSelectedTool = Boolean(event.selectedTool);
    const resolvedTool = event.selectedTool
      ? event.selectedTool
      : event.tool && event.tool.name === requestedName
        ? event.tool
        : hasLiveRegistry
          ? registry!.get!(requestedName)
          : event.tool;
    if (!resolvedTool) {
      return InterventionActions.proceed();
    }
    const effectiveName = resolvedTool.name ?? requestedName;
    const { mode } = getModeState(event.agent);
    const catalog = this.catalog ?? getAgentMcpToolCatalog(event.agent);
    return isVisibleInMode(
      mode,
      effectiveName,
      resolvedTool,
      catalog,
      isSelectedTool,
    )
      ? InterventionActions.proceed()
      : InterventionActions.deny(
          `Tool "${requestedName}" is not available in ${mode} mode.`,
        );
  }
}
