import {
  InterventionHandler,
  InterventionActions,
  type BeforeToolCallEvent,
  type OnError,
} from "@strands-agents/sdk";
import fs from "node:fs/promises";
import {
  catalogEntryMatchesTool,
  getAgentMcpToolCatalog,
  getCatalogEntryVisibilityOptions,
  type ToolCatalogEntry,
} from "../agent/mcp-tool-catalog.js";
import { getModeDefinition } from "../modes/definitions.js";
import { getPlanState } from "../state/plan.js";
import { getModeState } from "../state/session-mode.js";
import {
  INTERNAL_ALWAYS_ALLOWED,
  isImplicitlyAllowed,
  nonAgentModeMcpRejectionMessage,
  planModeWriteEditRejectionMessage,
  requiresExplicitMcpApproval,
  SWITCH_MODE_TOOL,
} from "../state/tool-approvals.js";
import { isYoloEnabled } from "../state/yolo.js";
import { getAllowlist } from "./allowlist.js";

const INPUT_PREVIEW_LIMIT = 1_024;
const PLAN_PREVIEW_MAX_BYTES = 8 * 1024;

export type ToolApprovalDecision = "allow" | "always";

export type ToolApprovalResult =
  ToolApprovalDecision | "reject" | { decision: "reject"; reason?: string };

export type SwitchModeApprovalAction = "switch" | "start_fresh_plan";

export type ToolApprovalRequest = {
  toolName: string;
  description?: string;
  input: unknown;
  inputPreview: string;
  prompt: string;
  /**
   * Human-facing preview of the artifact being acted on (e.g. the drafted plan
   * when leaving plan via {@link SWITCH_MODE_TOOL}). Frontends may render this
   * above the approve/decline choices.
   */
  preview?: string;
  /** Current session mode id when approving {@link SWITCH_MODE_TOOL}. */
  currentMode?: string;
  /** Target mode id from {@link SWITCH_MODE_TOOL} input. */
  targetMode?: string;
  /** Human-visible operation represented by this switch request. */
  switchModeAction?: SwitchModeApprovalAction;
  /**
   * Whether frontends may offer a persistent "Always allow" option for this
   * prompt. False for {@link SWITCH_MODE_TOOL} and for unannotated MCP tools
   * outside `agent` mode (which require per-call confirmation).
   */
  allowAlways?: boolean;
};

type ToolApprovalCallbacks = {
  onPromptStart?: (
    request: ToolApprovalRequest,
    event: BeforeToolCallEvent,
  ) => Promise<void> | void;
  onApproved?: (
    request: ToolApprovalRequest,
    event: BeforeToolCallEvent,
    decision: ToolApprovalDecision | "auto",
  ) => Promise<void> | void;
  onRejected?: (
    request: ToolApprovalRequest,
    event: BeforeToolCallEvent,
    reason: string,
  ) => Promise<void> | void;
};

export type ToolApprovalAsk = (
  request: ToolApprovalRequest,
  event: BeforeToolCallEvent,
) => Promise<ToolApprovalResult>;

export type HoomanToolApprovalInterventionConfig = ToolApprovalCallbacks & {
  ask: ToolApprovalAsk;
};

/** Display name for a session mode id (falls back to the raw id). */
export function modeDisplayName(modeId: string): string {
  return getModeDefinition(modeId)?.name ?? modeId;
}

function previewInput(input: unknown): string {
  try {
    const text = JSON.stringify(input, null, 2) ?? "null";
    return text.length > INPUT_PREVIEW_LIMIT
      ? `${text.slice(0, INPUT_PREVIEW_LIMIT)}\n... (truncated)`
      : text;
  } catch {
    return String(input);
  }
}

function isPlainObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function switchModeTarget(toolInput: unknown): string | undefined {
  if (!isPlainObjectRecord(toolInput)) {
    return undefined;
  }
  const next = toolInput.mode;
  return typeof next === "string" && next.trim() ? next.trim() : undefined;
}

function requestsFreshPlan(toolInput: unknown): boolean {
  return isPlainObjectRecord(toolInput) && toolInput.fresh === true;
}

/** True when {@link SWITCH_MODE_TOOL} is leaving plan for another mode. */
export function isLeavingPlanMode(
  toolName: string,
  toolInput: unknown,
  currentMode: string,
): boolean {
  if (toolName !== SWITCH_MODE_TOOL || currentMode !== "plan") {
    return false;
  }
  const next = switchModeTarget(toolInput);
  return typeof next === "string" && next !== "plan";
}

async function readPlanPreview(
  agent: BeforeToolCallEvent["agent"],
): Promise<string | null> {
  const { planFile } = getPlanState(agent);
  if (!planFile) {
    return null;
  }
  try {
    const buf = await fs.readFile(planFile);
    const slice = buf.subarray(0, Math.min(PLAN_PREVIEW_MAX_BYTES, buf.length));
    const text = slice.toString("utf8").trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

function toRejectReason(toolName: string, result: ToolApprovalResult): string {
  if (typeof result === "object" && result !== null && result.reason?.trim()) {
    return result.reason.trim();
  }
  return `Tool "${toolName}" was rejected by the user.`;
}

type AgentToolRegistryLike = {
  get?: (name: string) => unknown;
  catalogEntry?: (name: string) => Partial<ToolCatalogEntry> | undefined;
};

function resolveToolForEvent(
  event: BeforeToolCallEvent,
  toolName: string,
): {
  activeTool: BeforeToolCallEvent["tool"];
  catalogEntry: Partial<ToolCatalogEntry> | undefined;
  catalogTool: unknown;
  hasLiveRegistry: boolean;
} {
  const registry = (
    event.agent as unknown as { toolRegistry?: AgentToolRegistryLike }
  ).toolRegistry;
  const hasLiveRegistry =
    Boolean(registry) && typeof registry?.get === "function";
  const isSelectedTool = Boolean(event.selectedTool);

  let activeTool: BeforeToolCallEvent["tool"];
  if (event.selectedTool) {
    activeTool = event.selectedTool;
  } else if (event.tool && event.tool.name === toolName) {
    activeTool = event.tool;
  } else if (hasLiveRegistry) {
    activeTool = registry!.get!(toolName) as BeforeToolCallEvent["tool"];
  } else {
    activeTool = event.tool;
  }

  const lookupName = activeTool?.name ?? toolName;
  const catalog = getAgentMcpToolCatalog(event.agent);
  const candidateEntry =
    catalog?.get(lookupName) ??
    (typeof registry?.catalogEntry === "function"
      ? registry.catalogEntry(lookupName)
      : undefined);
  const catalogEntry =
    candidateEntry &&
    catalogEntryMatchesTool(candidateEntry, activeTool, isSelectedTool)
      ? candidateEntry
      : undefined;
  const catalogTool = catalogEntry?.tool;

  return { activeTool, catalogEntry, catalogTool, hasLiveRegistry };
}

export class HoomanToolApprovalIntervention extends InterventionHandler {
  public readonly name = "hooman:tool-approval";
  /** Fail closed: a throwing approval backend rejects the call. */
  public override readonly onError: OnError = "deny";

  private readonly ask: ToolApprovalAsk;
  private readonly onPromptStart?: ToolApprovalCallbacks["onPromptStart"];
  private readonly onApproved?: ToolApprovalCallbacks["onApproved"];
  private readonly onRejected?: ToolApprovalCallbacks["onRejected"];

  public constructor(config: HoomanToolApprovalInterventionConfig) {
    super();
    this.ask = config.ask;
    this.onPromptStart = config.onPromptStart;
    this.onApproved = config.onApproved;
    this.onRejected = config.onRejected;
  }

  public override async beforeToolCall(
    event: BeforeToolCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny>
  > {
    const toolName = event.toolUse.name;
    const { activeTool, catalogEntry, catalogTool, hasLiveRegistry } =
      resolveToolForEvent(event, toolName);
    const inspectedTool = activeTool ?? catalogTool;
    const visibilityTarget =
      catalogEntry &&
      typeof catalogEntry.readOnly === "boolean" &&
      Array.isArray(catalogEntry.modes) &&
      catalogEntry.tool
        ? getCatalogEntryVisibilityOptions(
            catalogEntry as Pick<
              ToolCatalogEntry,
              "readOnly" | "readOnlyHint" | "destructiveHint" | "modes" | "tool"
            >,
          )
        : inspectedTool;
    const effectiveToolName = activeTool?.name ?? toolName;
    const nameMatchesActiveTool = !activeTool || activeTool.name === toolName;
    let request = this.buildRequest(event, effectiveToolName, inspectedTool);
    const currentMode = getModeState(event.agent).mode;
    // Every switch_mode call (enter plan, leave plan, ask↔agent, etc.) must
    // prompt — never skip via yolo, INTERNAL_ALWAYS_ALLOWED, implicit paths,
    // or a persisted allowlist entry.
    const isSwitchMode =
      toolName === SWITCH_MODE_TOOL || effectiveToolName === SWITCH_MODE_TOOL;
    const leavingPlan = isLeavingPlanMode(
      effectiveToolName,
      event.toolUse.input,
      currentMode,
    );
    if (isSwitchMode) {
      const targetMode = switchModeTarget(event.toolUse.input);
      const startsFreshPlan =
        currentMode === "plan" &&
        targetMode === "plan" &&
        requestsFreshPlan(event.toolUse.input);
      request = {
        ...request,
        currentMode,
        ...(targetMode ? { targetMode } : {}),
        switchModeAction: startsFreshPlan ? "start_fresh_plan" : "switch",
      };

      const missingPlanDocument =
        currentMode === "plan" &&
        targetMode === "plan" &&
        !getPlanState(event.agent).planFile;
      if (
        nameMatchesActiveTool &&
        targetMode === currentMode &&
        !startsFreshPlan &&
        !missingPlanDocument
      ) {
        await this.onApproved?.(request, event, "auto");
        return InterventionActions.proceed();
      }
    }

    const planReject = planModeWriteEditRejectionMessage(
      event.agent,
      effectiveToolName,
      event.toolUse.input,
    );
    if (planReject) {
      await this.onRejected?.(request, event, planReject);
      return InterventionActions.deny(planReject);
    }

    const mcpReject = nonAgentModeMcpRejectionMessage(
      event.agent,
      effectiveToolName,
      visibilityTarget,
    );
    if (mcpReject) {
      await this.onRejected?.(request, event, mcpReject);
      return InterventionActions.deny(mcpReject);
    }

    if (!isSwitchMode && !activeTool && hasLiveRegistry) {
      // Tool is neither registered/visible nor activated in the live registry;
      // let the SDK report "not found in registry" without popping a phantom
      // approval prompt or persisting a tool-wide allowlist rule.
      return InterventionActions.proceed();
    }

    const forceExplicitApproval =
      isSwitchMode ||
      requiresExplicitMcpApproval(currentMode, visibilityTarget);
    request = {
      ...request,
      allowAlways: !forceExplicitApproval,
    };

    if (
      !forceExplicitApproval &&
      (isYoloEnabled(event.agent) ||
        (nameMatchesActiveTool &&
          (INTERNAL_ALWAYS_ALLOWED.has(toolName) ||
            isImplicitlyAllowed(toolName, event.toolUse.input, currentMode) ||
            getAllowlist().isAllowed(toolName, event.toolUse.input))))
    ) {
      await this.onApproved?.(request, event, "auto");
      return InterventionActions.proceed();
    }

    if (leavingPlan) {
      const preview = await readPlanPreview(event.agent);
      if (preview) {
        request = { ...request, preview };
      }
    }

    await this.onPromptStart?.(request, event);
    const result = await this.ask(request, event);
    if (result === "allow") {
      await this.onApproved?.(request, event, "allow");
      return InterventionActions.proceed();
    }
    if (result === "always") {
      // switch_mode and unverified MCP tools outside agent mode must never
      // persist a tool-wide "always allow" — treat as one-shot allow.
      if (forceExplicitApproval) {
        await this.onApproved?.(request, event, "allow");
        return InterventionActions.proceed();
      }
      getAllowlist().allowAlways(effectiveToolName, event.toolUse.input);
      await this.onApproved?.(request, event, "always");
      return InterventionActions.proceed();
    }

    const reason = toRejectReason(effectiveToolName, result);
    await this.onRejected?.(request, event, reason);
    return InterventionActions.deny(reason);
  }

  private buildRequest(
    event: BeforeToolCallEvent,
    toolName: string,
    resolvedTool?: unknown,
  ): ToolApprovalRequest {
    const fallbackTool =
      event.selectedTool ??
      (event.tool?.name === toolName ? event.tool : undefined);
    const rawDescription = (
      (resolvedTool ?? fallbackTool) as { description?: unknown } | undefined
    )?.description;
    const description =
      typeof rawDescription === "string" ? rawDescription.trim() : undefined;
    const inputPreview = previewInput(event.toolUse.input);
    return {
      toolName,
      description,
      input: event.toolUse.input,
      inputPreview,
      prompt: `Tool "${toolName}" requires human approval. Input: ${inputPreview}`,
    };
  }
}
