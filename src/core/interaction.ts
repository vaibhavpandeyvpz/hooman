export type ToolApprovalDecision = "allow" | "always";

export type ToolApprovalResult =
  ToolApprovalDecision | "reject" | { decision: "reject"; reason?: string };

export type SwitchModeApprovalAction = "switch" | "start_fresh_plan";

export type ToolApprovalRequest = {
  toolName: string;
  description?: string;
  input: unknown;
  inputPreview: string;
  /** Scope of "always" in this project. Omitted when only one-time approval is available. */
  alwaysScope?: string;
  prompt: string;
  /**
   * Human-facing preview of the artifact being acted on (e.g. the drafted plan
   * when leaving plan via `switch_mode`). Frontends may render this
   * above the approve/decline choices.
   */
  preview?: string;
  /** Current session mode id when approving `switch_mode`. */
  currentMode?: string;
  /** Target mode id from `switch_mode` input. */
  targetMode?: string;
  /** Human-visible operation represented by this switch request. */
  switchModeAction?: SwitchModeApprovalAction;
};

/**
 * Optional per-agent ask-user backend.
 *
 * When a frontend has an interactive human available (chat TUI, exec with a
 * TTY, an ACP client), it registers a backend here and the `ask_user` tool
 * routes questions through it, blocking the tool call until the user answers
 * or dismisses. When no backend is registered (daemon mode, non-interactive
 * exec, subagents), the tool reports that no user is available so the model
 * can proceed autonomously.
 */
export type AskUserRequest = {
  /** The question to present to the user. */
  question: string;
  /** 2–6 answer choices, in display order. */
  options: string[];
  /** Request masked text entry instead of choices. */
  secret?: boolean;
  /** Tool-use id of the `ask_user` call, for frontends that key UI on it. */
  toolUseId?: string;
  /** Turn cancel signal; backends should resolve as dismissed on abort. */
  signal?: AbortSignal;
  expiresAt?: number;
};

export type AskUserResponse =
  | {
      kind: "answered";
      /** One of {@link AskUserRequest.options} or free text typed by the user. */
      answer: string;
    }
  | { kind: "dismissed" }
  /**
   * The backend exists but could not reach a user for this particular call
   * (e.g. a channel job whose originating server does not relay questions).
   * Reported to the model the same as having no backend at all.
   */
  | { kind: "unavailable" };

export type AskUserBackend = {
  supportsSecret?: boolean;
  ask(request: AskUserRequest): Promise<AskUserResponse>;
};
