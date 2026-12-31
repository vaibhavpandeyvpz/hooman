import { voiceControl } from "../agent/voice-action.js";
import { approvalPreview, approvalScope } from "./presentation.js";
import { notifyAttention } from "../notifications/index.js";
import {
  InterventionHandler,
  InterventionActions,
  type BeforeToolCallEvent,
  type OnError,
} from "@strands-agents/sdk";
import fs from "node:fs/promises";
import { getModeDefinition } from "../modes/definitions.js";
import { getPlanState } from "../state/plan.js";
import { getModeState } from "../state/session-mode.js";
import {
  INTERNAL_ALWAYS_ALLOWED,
  isImplicitlyAllowed,
  planModeWriteEditRejectionMessage,
  SWITCH_MODE_TOOL,
} from "../state/tool-approvals.js";
import { isYoloEnabled } from "../state/yolo.js";
import { Allowlist, trustedAllowlistPath } from "./allowlist.js";
import { hookAllows } from "../agent/command-hooks.js";

import {
  PROMPT_TIMEOUT_MS,
  waitForInput,
  type PromptDeadline,
} from "./prompt-deadline.js";

import type {
  ToolApprovalDecision,
  ToolApprovalResult,
  ToolApprovalRequest,
} from "../interaction.js";

export type {
  ToolApprovalDecision,
  ToolApprovalResult,
  ToolApprovalRequest,
  SwitchModeApprovalAction,
} from "../interaction.js";

const PLAN_PREVIEW_MAX_BYTES = 8 * 1024;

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
  deadline?: PromptDeadline,
) => Promise<ToolApprovalResult>;

export type HoomanToolApprovalInterventionConfig = ToolApprovalCallbacks & {
  /** VS Code Workspace Trust replaces the saved project decision. */
  workspaceRoots?: readonly string[];
  ask: (
    request: ToolApprovalRequest,
    event: BeforeToolCallEvent,
    deadline: PromptDeadline,
  ) => Promise<ToolApprovalResult>;
};

/** Display name for a session mode id (falls back to the raw id). */
export function modeDisplayName(modeId: string): string {
  return getModeDefinition(modeId)?.name ?? modeId;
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

export class HoomanToolApprovalIntervention extends InterventionHandler {
  public readonly name = "hooman:tool-approval";
  /** Fail closed: a throwing approval backend rejects the call. */
  public override readonly onError: OnError = "deny";

  private readonly workspaceRoots?: readonly string[];
  private readonly ask: HoomanToolApprovalInterventionConfig["ask"];
  private readonly onPromptStart?: ToolApprovalCallbacks["onPromptStart"];
  private readonly onApproved?: ToolApprovalCallbacks["onApproved"];
  private readonly onRejected?: ToolApprovalCallbacks["onRejected"];

  public constructor(config: HoomanToolApprovalInterventionConfig) {
    super();
    this.workspaceRoots = config.workspaceRoots;
    this.ask = config.ask;
    this.onPromptStart = config.onPromptStart;
    this.onApproved = config.onApproved;
    this.onRejected = config.onRejected;
  }

  /** Reuse the approval backend without sending child events to the main transcript. */
  public forSubagent() {
    return new HoomanToolApprovalIntervention({
      ask: this.ask,
      workspaceRoots: this.workspaceRoots,
    });
  }

  public override async beforeToolCall(
    event: BeforeToolCallEvent,
  ): Promise<
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.deny>
  > {
    const toolName = event.toolUse.name;
    let request = this.buildRequest(event);
    const currentMode = getModeState(event.agent).mode;
    // Every switch_mode call (enter plan, leave plan, ask↔agent, etc.) must
    // prompt — never skip via yolo, INTERNAL_ALWAYS_ALLOWED, implicit paths,
    // or a persisted allowlist entry.
    const isSwitchMode = toolName === SWITCH_MODE_TOOL;
    const leavingPlan = isLeavingPlanMode(
      toolName,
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
      toolName,
      event.toolUse.input,
    );
    if (planReject) {
      await this.onRejected?.(request, event, planReject);
      return InterventionActions.deny(planReject);
    }

    if (
      !isSwitchMode &&
      (isYoloEnabled(event.agent) ||
        hookAllows(event) ||
        INTERNAL_ALWAYS_ALLOWED.has(toolName) ||
        isImplicitlyAllowed(toolName, event.toolUse.input, currentMode))
    ) {
      await this.onApproved?.(request, event, "auto");
      return InterventionActions.proceed();
    }

    const filePath = isSwitchMode
      ? undefined
      : trustedAllowlistPath(this.workspaceRoots);
    if (filePath) {
      if (
        new Allowlist({ filePath }).isAllowed(toolName, event.toolUse.input)
      ) {
        await this.onApproved?.(request, event, "auto");
        return InterventionActions.proceed();
      }
      request.alwaysScope = approvalScope(toolName, event.toolUse.input);
    }

    if (leavingPlan) {
      const preview = await readPlanPreview(event.agent);
      if (preview) {
        request = { ...request, preview };
      }
    }

    await this.onPromptStart?.(request, event);
    const result = await waitForInput<ToolApprovalResult>(
      isSwitchMode
        ? PROMPT_TIMEOUT_MS.switchMode
        : PROMPT_TIMEOUT_MS.permission,
      event.agent.cancelSignal,
      {
        decision: "reject",
        reason: `Tool "${toolName}" was denied without approval.`,
      },
      (deadline) => {
        void notifyAttention(event.agent, "approval");
        return this.ask(request, event, deadline);
      },
    );
    if (result === "allow") {
      await this.onApproved?.(request, event, "allow");
      return InterventionActions.proceed();
    }
    if (result === "always") {
      // The project or its trust decision may have changed during the prompt.
      if (!filePath || trustedAllowlistPath(this.workspaceRoots) !== filePath) {
        await this.onApproved?.(request, event, "allow");
        return InterventionActions.proceed();
      }
      // Include any grants saved while this prompt was open.
      new Allowlist({ filePath }).allowAlways(toolName, event.toolUse.input);
      await this.onApproved?.(request, event, "always");
      return InterventionActions.proceed();
    }

    const reason = toRejectReason(toolName, result);
    await this.onRejected?.(request, event, reason);
    return InterventionActions.deny(reason);
  }

  private buildRequest(event: BeforeToolCallEvent): ToolApprovalRequest {
    const toolName = event.toolUse.name;
    const description = event.tool?.description?.trim();
    const control = voiceControl(event.agent, event.toolUse.toolUseId);
    const inputPreview = approvalPreview(
      control
        ? {
            role: control.role,
            label: control.name,
            input: event.toolUse.input,
          }
        : event.toolUse.input,
    );
    return {
      toolName,
      description,
      input: event.toolUse.input,
      inputPreview,
      prompt: `Tool "${toolName}" requires human approval. Input: ${inputPreview}`,
    };
  }
}
