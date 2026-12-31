import { sideTurn } from "../core/side/context.js";
import type { PromptDeadline } from "../core/approvals/prompt-deadline.js";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolution,
} from "./types.js";
import { HoomanToolApprovalIntervention } from "../core/approvals/intervention.js";
import type {
  ToolApprovalRequest,
  ToolApprovalResult,
} from "../core/approvals/intervention.js";

type QueueItem = {
  request: ApprovalRequest;
  resolve: (resolution: ApprovalResolution) => void;
};

export class ChatApprovalController {
  private readonly queue: QueueItem[] = [];
  private readonly listeners = new Set<() => void>();
  private nextId = 0;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public get pending(): ApprovalRequest | null {
    return this.queue[0]?.request ?? null;
  }

  public request(
    request: ToolApprovalRequest,
    { expiresAt, signal }: PromptDeadline,
  ): Promise<ApprovalResolution> {
    const queued: ApprovalRequest = {
      id: String(this.nextId++),
      ...(sideTurn.getStore() ? { side: true } : {}),
      expiresAt,
      toolName: request.toolName,
      description: request.description,
      inputPreview: request.inputPreview,
      alwaysScope: request.alwaysScope,
      input: request.input,
      ...(request.preview ? { preview: request.preview } : {}),
      ...(request.currentMode ? { currentMode: request.currentMode } : {}),
      ...(request.targetMode ? { targetMode: request.targetMode } : {}),
      ...(request.switchModeAction
        ? { switchModeAction: request.switchModeAction }
        : {}),
    };
    return new Promise<ApprovalResolution>((resolve) => {
      const onAbort = () => {
        const index = this.queue.indexOf(item);
        if (index !== -1) this.queue.splice(index, 1);
        resolve({ decision: "reject" });
        this.emit();
      };
      const item: QueueItem = {
        request: queued,
        resolve: (answer) => {
          signal.removeEventListener("abort", onAbort);
          resolve(answer);
        },
      };
      this.queue.push(item);
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
      this.emit();
    });
  }

  public decide(id: string, decision: ApprovalDecision, reason?: string): void {
    const item = this.queue[0];
    if (item?.request.id !== id) return;
    this.queue.shift();
    item.resolve(
      reason?.trim() ? { decision, reason: reason.trim() } : { decision },
    );
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function createChatApprovalIntervention(
  controller: ChatApprovalController,
) {
  return new HoomanToolApprovalIntervention({
    ask: async (request, _event, deadline): Promise<ToolApprovalResult> => {
      const resolution = await controller.request(request, deadline);
      if (resolution.decision === "reject") {
        return resolution.reason
          ? { decision: "reject", reason: resolution.reason }
          : "reject";
      }
      return resolution.decision;
    },
  });
}
