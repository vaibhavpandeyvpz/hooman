import { bindSpeechGate } from "../voice/action-gate.js";
import { hooksFor } from "./command-hooks.js";
import { parseGoal, steerGoalPrompt } from "../prompts/goal.js";
import { InterventionActions, Message, TextBlock } from "@strands-agents/sdk";
import type {
  AfterModelCallEvent,
  BeforeModelCallEvent,
  BeforeToolCallEvent,
  ContentBlock,
} from "@strands-agents/sdk";
import { SteeringHandler } from "@strands-agents/sdk/vended-interventions/steering";

/**
 * One message queued to steer a running turn — mirrors a prompt submission
 * (freeform text plus resolved attachment paths) without depending on any
 * particular front-end's prompt-input type.
 */
export type QueuedSteeringPrompt = {
  text: string;
  attachments: string[];
};

function formatSteeringPrompt(prompt: QueuedSteeringPrompt): string {
  const text = prompt.text.trim();
  if (prompt.attachments.length === 0) {
    return text || "[empty prompt]";
  }

  const attachmentLines = prompt.attachments.map(
    (attachmentPath) => `[attachment] ${attachmentPath}`,
  );
  return [text || "[attachments only]", ...attachmentLines].join("\n");
}

export const STEERING_PREFACE =
  "The user sent follow-up guidance while this turn was still running.\n\n" +
  "Update your plan before continuing. Treat the following as current user steering:";

/**
 * Buffers messages sent while a turn is already running so they can be
 * injected into the *current* turn via {@link ChatTurnSteeringIntervention}
 * instead of waiting in line for a brand new one. Front-ends (chat TUI, ACP
 * bridge, a web client, etc.) push into this from their own "send message"
 * handler whenever a turn is already in flight.
 */
export class ChatTurnSteeringController {
  constructor(readonly source: "user" | "parent" = "user") {}
  listening = false;
  endVoice() {
    this.listening = false;
    this.releaseSpeech();
  }
  private speech?: ReturnType<typeof Promise.withResolvers<void>>;
  private utterances = 0;
  private deliveries = 0;
  beginSpeech(running: boolean) {
    // A second onset may precede the first prompt's ACP round trip.
    this.utterances++;
    if (running || this.utterances > 1) this.holdSpeech();
  }
  expectSpeechDelivery() {
    this.deliveries++;
  }
  get awaitingSpeechDelivery() {
    return this.deliveries > 0;
  }
  finishSpeech(delivered = true) {
    if (delivered && this.deliveries) this.deliveries--;
    if (this.utterances > 1) this.utterances--;
    else this.releaseSpeech();
  }
  holdSpeech() {
    this.speech ??= Promise.withResolvers<void>();
  }
  releaseSpeech() {
    this.utterances = 0;
    this.deliveries = 0;
    this.speech?.resolve();
    this.speech = undefined;
  }
  get hearing() {
    return this.speech?.promise;
  }
  private readonly queued: { blocks: ContentBlock[]; goal?: string }[] = [];
  private activate?: (goal: string) => void;
  private needsApproval = false;

  bindGoals(activate: (goal: string) => void, needsApproval: boolean) {
    this.activate = activate;
    this.needsApproval = needsApproval;
    if (!needsApproval) {
      for (const item of this.queued) if (item.goal) activate(item.goal);
    }
  }

  endTurn() {
    this.activate = undefined;
    this.queued.length = 0;
  }

  public queue(prompts: readonly QueuedSteeringPrompt[]): boolean {
    const previous = this.queued.length;
    for (const prompt of prompts) {
      const goal = parseGoal(prompt.text);
      if (goal === "") continue;
      const text = goal ? steerGoalPrompt(goal) : prompt.text;
      this.queueContent(
        [new TextBlock(formatSteeringPrompt({ ...prompt, text }))],
        goal,
      );
    }
    return this.queued.length > previous;
  }

  public queueContent(content: readonly ContentBlock[], goal?: string): void {
    if (content.length > 0) {
      this.queued.push({ blocks: [...content], goal });
      if (goal && !this.needsApproval) this.activate?.(goal);
    }
  }

  public get hasPending(): boolean {
    return this.queued.length > 0;
  }

  /** Drain a text-only projection; use drainMessage to retain media. */
  public drainFeedback(): string | null {
    const message = this.drainMessage();
    return message
      ? message.content
          .filter((block) => block.type === "textBlock")
          .map((block) => block.text)
          .join("")
      : null;
  }

  public drainMessage(): Message | null {
    return steeringMessage(
      this.queued.splice(0).map(({ blocks }) => blocks),
      this.source,
    );
  }

  async drainApproved(submit: (blocks: ContentBlock[]) => Promise<string[]>) {
    const accepted = await Promise.all(
      this.queued.splice(0).map(async ({ blocks, goal }) => {
        try {
          const extra = await submit(blocks);
          return {
            goal,
            blocks: [...blocks, ...extra.map((text) => new TextBlock(text))],
          };
        } catch (error) {
          console.warn("Hook denied steering request:", error);
          return undefined;
        }
      }),
    );
    // Apply accepted goals in submission order, even if hooks complete out of order.
    for (const item of accepted) if (item?.goal) this.activate?.(item.goal);
    return steeringMessage(
      accepted.flatMap((item) => (item ? [item.blocks] : [])),
      this.source,
    );
  }
}

function steeringMessage(
  prompts: ContentBlock[][],
  source: "user" | "parent",
): Message | null {
  if (!prompts.length) return null;
  const content: ContentBlock[] = [
    new TextBlock(
      source === "parent"
        ? "The parent agent updated your assignment. Apply this guidance within your existing instructions and tool limits."
        : STEERING_PREFACE,
    ),
  ];
  for (const [index, prompt] of prompts.entries()) {
    const [first, ...rest] = prompt;
    const prefix = `\n\n${index + 1}. `;
    if (first?.type === "textBlock") {
      content.push(new TextBlock(prefix + first.text), ...rest);
    } else {
      content.push(new TextBlock(prefix), ...prompt);
    }
  }
  return new Message({ role: "user", content });
}

/**
 * Injects {@link ChatTurnSteeringController} feedback into the running turn
 * via the `@strands-agents/sdk` steering intervention contract — on the next
 * tool call, or (if the turn is about to stop) on the model's stop event, so
 * "steered" guidance lands before the turn would otherwise finish.
 */
export class ChatTurnSteeringIntervention extends SteeringHandler {
  public readonly name = "hooman:chat-turn-steering";

  public constructor(private readonly controller: ChatTurnSteeringController) {
    super();
  }

  public override beforeToolCall(
    _event: BeforeToolCallEvent,
  ):
    | ReturnType<typeof InterventionActions.proceed>
    | ReturnType<typeof InterventionActions.guide>
    | Promise<
        | ReturnType<typeof InterventionActions.guide>
        | ReturnType<typeof InterventionActions.proceed>
      > {
    if (_event.agent) bindSpeechGate(_event.agent, this.controller);
    const hold = this.controller.hearing;
    if (hold) return hold.then(() => this.beforeToolCall(_event));
    return this.controller.hasPending
      ? InterventionActions.guide(
          this.controller.source === "parent"
            ? "Review the parent agent’s update before calling tools again."
            : "The user sent follow-up guidance. Review it before calling tools again.",
        )
      : InterventionActions.proceed();
  }

  public override beforeModelCall(
    event: BeforeModelCallEvent,
  ):
    | ReturnType<typeof InterventionActions.proceed>
    | Promise<ReturnType<typeof InterventionActions.proceed>> {
    // At this boundary any preceding tool uses already have their tool results.
    if (!this.controller.hasPending) return InterventionActions.proceed();
    const hooks = hooksFor(event.agent);
    if (hooks?.has("UserPromptSubmit")) {
      // Each queued submission has its own decision, before UI formatting or batching.
      return this.controller
        .drainApproved((blocks) => hooks.submit(event.agent, blocks))
        .then((message) => {
          if (message) event.agent.messages.push(message);
          return InterventionActions.proceed();
        });
    }
    const message = this.controller.drainMessage();
    if (message) event.agent.messages.push(message);
    return InterventionActions.proceed();
  }

  public override afterModelCall(
    event: AfterModelCallEvent,
  ): ReturnType<typeof InterventionActions.proceed> {
    if (event.stopData && this.controller.hasPending) {
      event.retry = true;
    }
    return InterventionActions.proceed();
  }
}

export function createChatTurnSteeringIntervention(
  controller: ChatTurnSteeringController,
): ChatTurnSteeringIntervention {
  return new ChatTurnSteeringIntervention(controller);
}
