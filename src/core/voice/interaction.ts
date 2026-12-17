import type { AgentResultEvent } from "@strands-agents/sdk";
import { Vision } from "../vision/index.js";
import { voicePrompt, type Utterance } from "./prompt.js";
import { SpeechOutput } from "./audio/output.js";
import { WindowObservation } from "../vision/window.js";
import { shortcut } from "./commands.js";
import type { VoiceEvent, VoiceSettings } from "./types.js";

export class VoiceInteraction {
  private pending?: Utterance;
  private readonly speech: SpeechOutput;
  private readonly window: WindowObservation;
  private readonly vision: Vision;
  private readonly visual: boolean;
  private readonly images: boolean;
  private readback = false;
  private playing = false;
  private ready: Extract<VoiceEvent, { type: "status" }> = {
    type: "status",
    text: "Listening",
  };
  private feedback = "";
  private capturing = false;
  constructor(
    private settings: VoiceSettings,
    private notify: (e: VoiceEvent) => void,
    {
      speech = new SpeechOutput(),
      window = new WindowObservation(),
      vision = new Vision(),
      images = false,
    } = {},
  ) {
    this.speech = speech;
    this.window = window;
    this.vision = vision;
    this.images = images;
    this.visual = !!settings.screenshot && images;
  }
  private say(text: string) {
    this.speech.speak(
      text,
      () => {
        this.playing = false;
        this.event({
          type: "status",
          text: "Listening · speech output unavailable",
        });
      },
      (active) => {
        this.playing = active;
        if (active)
          this.event({
            type: "status",
            text: "Reading aloud · speak to interrupt",
          });
        else this.notify(this.ready);
      },
    );
  }

  event(e: VoiceEvent) {
    switch (e.type) {
      case "speech":
        this.capturing = true;
        this.interrupt();
        this.pending = undefined;
        this.feedback = "";
        if (this.visual) this.vision.begin();
        if (this.settings.foreground) this.window.start();
        break;
      case "quiet":
        if (this.settings.foreground) this.window.refresh();
        if (this.visual) this.vision.refresh();
        return;
      case "empty":
        this.capturing = false;
        this.window.stop();
        this.vision.take();
        break;
      case "final":
        return this.confirm(e.text);
      case "status":
        if (e.listening) return this.listening(e);
    }
    if (e.type === "partial") e = { ...e, text: "Transcribing · " + e.text };
    if (e.type === "status" && e.text === "Finishing…")
      e = { ...e, text: "Transcribing…" };
    this.notify(
      this.visual && !this.vision.failed && e.type !== "error"
        ? { ...e, screen: true }
        : e,
    );
  }

  private listening(e: Extract<VoiceEvent, { type: "status" }>) {
    if (this.visual) this.vision.start();
    const flags = [
      this.settings.screenshot
        ? !this.images
          ? "needs image model"
          : this.vision.failed
            ? "capture unavailable"
            : "screenshot on"
        : "",
      this.settings.readback ? "readback on" : "",
      this.settings.foreground ? "foreground on" : "",
      this.feedback,
    ].filter(Boolean);
    if (flags.length) e = { ...e, text: e.text + " · " + flags.join(" · ") };

    this.ready = e;
    if (!this.playing) this.notify(e);
  }

  private localReply(text: string, spoken = text) {
    this.feedback = text;
    this.notify({ type: "empty", text });
    if (this.settings.readback && spoken) this.say(spoken);
  }

  private confirm(text: string) {
    this.capturing = false;
    this.pending = undefined;
    const window = this.window.take();
    const frame = this.vision.take();
    const action = shortcut(text, this.settings.shortcuts);
    if (action === "cancel" || action === "off")
      return this.notify({ type: "final", text, command: action });
    if (this.speech.echo(text)) return this.localReply("");
    if (this.settings.foreground && action === "window") {
      if (!window) return this.localReply("No stable foreground window");
      return this.localReply(
        [window.app, window.title].filter(Boolean).join(" · "),
        window.app,
      );
    }
    if (this.visual && action === "changes") {
      if (!frame?.compared)
        return this.localReply("No comparable window frame");
      return this.localReply(
        frame.patch?.crops.length === 0
          ? "No visible change since the reference frame"
          : "The window changed since the reference frame",
      );
    }
    const direction =
      action === "scrollUp"
        ? "up"
        : action === "scrollDown"
          ? "down"
          : undefined;
    this.pending = { text, window, frame, direction, at: Date.now() };
    if (this.visual) {
      if (!frame) this.feedback = "no stable frame";
      else if (!frame.patch) this.feedback = "frame ready";
      else
        this.feedback = frame.patch.crops.length
          ? "region update"
          : "unchanged";
    }
    if (this.settings.readback) this.speech.warm();
    this.notify({ type: "final", text });
  }
  // Only the next matching prompt can consume this transcript and its context.
  prompt(
    text: string,
    agent?: Parameters<typeof voicePrompt>[1],
    images = false,
  ): { text: string; image?: Buffer } {
    const utterance = this.pending;
    this.pending = undefined;
    this.interrupt();
    if (
      !utterance ||
      text !== utterance.text ||
      Date.now() - utterance.at > 5000
    )
      return { text };
    this.readback = !!this.settings.readback;
    return voicePrompt(
      utterance,
      agent,
      this.vision,
      !!this.settings.screenshot,
      this.visual && images,
    );
  }
  // Read only the final assistant text. Tool input, reasoning and partial
  // responses never reach the speech synthesizer.
  output({ result, agent }: AgentResultEvent) {
    const enabled = this.readback;
    this.readback = false;
    if (
      !enabled ||
      this.capturing ||
      agent.cancelSignal.aborted ||
      result.stopReason !== "endTurn" ||
      result.lastMessage.role !== "assistant"
    )
      return;
    const text = result.lastMessage.content
      .filter((b) => b.type === "textBlock")
      .map((b) => b.text)
      .join(" ");
    if (text) this.say(text);
  }
  interrupt() {
    this.speech.interrupt();
    if (this.playing && !this.capturing) this.notify(this.ready);
    this.playing = false;
    this.readback = false;
  }
  stop() {
    this.window.stop();
    this.vision.stop();
    this.speech.stop();
    this.playing = false;
    this.pending = undefined;
    this.readback = false;
  }
}
