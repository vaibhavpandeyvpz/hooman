import { sideTurn } from "../core/side/context.js";
import type {
  AskUserBackend,
  AskUserRequest,
  AskUserResponse,
} from "../core/tools/ask-user.js";

export type ChatQuestion = {
  side?: boolean;
  id: string;
  expiresAt?: number;
  question: string;
  options: string[];
  secret?: boolean;
};

type QueueItem = {
  request: ChatQuestion;
  resolve: (response: AskUserResponse) => void;
};

/**
 * FIFO queue bridging the `ask_user` tool (which blocks inside its callback)
 * to the Ink chrome, mirroring {@link ChatApprovalController}: the tool awaits
 * `request()`, the UI renders `pending` and calls `answer()`/`dismiss()`.
 */
export class ChatQuestionController {
  private readonly queue: QueueItem[] = [];
  private readonly listeners = new Set<() => void>();
  private nextId = 0;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public get pending(): ChatQuestion | null {
    return this.queue[0]?.request ?? null;
  }

  public request(request: AskUserRequest): Promise<AskUserResponse> {
    const queued: ChatQuestion = {
      id: String(this.nextId++),
      ...(sideTurn.getStore() ? { side: true } : {}),
      expiresAt: request.expiresAt,
      question: request.question,
      options: request.options,
      secret: request.secret,
    };
    return new Promise<AskUserResponse>((resolve) => {
      const item: QueueItem = { request: queued, resolve };
      this.queue.push(item);
      if (request.signal) {
        const onAbort = () => {
          const index = this.queue.indexOf(item);
          if (index !== -1) {
            this.queue.splice(index, 1);
            resolve({ kind: "dismissed" });
            this.emit();
          }
        };
        if (request.signal.aborted) {
          onAbort();
          return;
        }
        const signal = request.signal;
        signal.addEventListener("abort", onAbort, { once: true });
        item.resolve = (response) => {
          signal.removeEventListener("abort", onAbort);
          resolve(response);
        };
      }
      this.emit();
    });
  }

  public answer(id: string, answer: string): void {
    this.resolveNext(id, { kind: "answered", answer });
  }

  public dismiss(id: string): void {
    this.resolveNext(id, { kind: "dismissed" });
  }

  private resolveNext(id: string, response: AskUserResponse): void {
    const item = this.queue[0];
    if (item?.request.id !== id) return;
    this.queue.shift();
    item.resolve(response);
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function createChatAskUserBackend(
  controller: ChatQuestionController,
): AskUserBackend {
  return {
    supportsSecret: true,
    ask: (request) => controller.request(request),
  };
}
