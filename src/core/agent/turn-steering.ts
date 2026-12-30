import { bindSpeechGate } from "../voice/action-gate.js";
import { pluginsFor } from "../plugins/hooks.js";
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
  private readonly queued: ContentBlock[][] = [];

  public queue(prompts: readonly QueuedSteeringPrompt[]): boolean {
    for (const prompt of prompts) {
      this.queueContent([new TextBlock(formatSteeringPrompt(prompt))]);
    }
    return prompts.length > 0;
  }

  public queueContent(content: readonly ContentBlock[]): void {
    if (content.length > 0) {
      this.queued.push([...content]);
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

  public drainPrompts(): ContentBlock[][] {
    return this.queued.splice(0);
  }

  public drainMessage(): Message | null {
    return steeringMessage(this.drainPrompts());
  }
}

function steeringMessage(prompts: ContentBlock[][]): Message | null {
  if (!prompts.length) return null;
  const content: ContentBlock[] = [new TextBlock(STEERING_PREFACE)];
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
          "The user sent follow-up guidance. Review it before calling tools again.",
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
    const plugins = pluginsFor(event.agent);
    if (plugins?.has("UserPromptSubmit")) {
      // Each queued submission has its own decision, before UI formatting or batching.
      const pending = this.controller.drainPrompts();
      return Promise.all(
        pending.map(async (blocks) => {
          try {
            const extra = await plugins.submit(event.agent, blocks);
            return [[...blocks, ...extra.map((text) => new TextBlock(text))]];
          } catch (error) {
            console.warn("Plugin denied steering request:", error);
            return [];
          }
        }),
      ).then((accepted) => {
        const message = steeringMessage(accepted.flat());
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
