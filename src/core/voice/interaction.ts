import { readControls, type Control } from "../vision/controls.js";
import type { WindowInfo } from "../vision/window.js";
import type { AgentResultEvent } from "@strands-agents/sdk";
import { Vision } from "../vision/index.js";
import { voicePrompt, type Utterance } from "./prompt.js";
import { SpeechOutput } from "./audio/output.js";
import { WindowObservation } from "../vision/window.js";
import type { Decide, Decision } from "../decisions/routes.js";
import type { VoiceEvent, VoiceSettings } from "./types.js";

export class VoiceInteraction {
  private scan?: typeof readControls;
  private observed?: { at: number; controls: Control[] };
  private readonly observe = (w: WindowInfo, signal: AbortSignal) => {
    if (!this.scan || (this.observed && Date.now() - this.observed.at < 1000))
      return;
    const observation = { at: Date.now(), controls: [] as Control[] };
    this.observed = observation;
    void this.scan(w, signal).then((controls) => {
      if (!signal.aborted) observation.controls = controls;
    });
  };
  private firstDecision = true;
  private deciding?: AbortController;
  private readonly decide?: Decide;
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
      decide,
      scan = readControls,
    }: {
      speech?: SpeechOutput;
      window?: WindowObservation;
      vision?: Vision;
      images?: boolean;
      decide?: Decide;
      scan?: typeof readControls;
    } = {},
  ) {
    this.decide = decide;
    if (settings.controls && settings.foreground && decide) this.scan = scan;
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
        this.deciding?.abort();
        this.deciding = undefined;
        this.observed = undefined;
        this.capturing = true;
        this.interrupt();
        this.pending = undefined;
        this.feedback = "";
        if (this.visual) this.vision.begin();
        if (this.settings.foreground) this.window.start(this.observe);
        break;
      case "quiet":
        if (this.settings.foreground) this.window.refresh(this.observe);
        if (this.visual) this.vision.refresh();
        return;
      case "empty":
        this.capturing = false;
        this.observed = undefined;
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
      this.scan && "controls on",
      this.settings.decision &&
        "decisions · " + this.settings.decision.provider,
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

  private async confirm(text: string) {
    this.capturing = false;
    this.pending = undefined;
    const window = this.window.take();
    const controls =
      window && this.observed && Date.now() - this.observed.at < 2000
        ? this.observed.controls
        : [];
    this.observed = undefined;
    const frame = this.vision.take();
    this.deciding?.abort();
    this.deciding = undefined;
    if (this.speech.echo(text)) return this.localReply("");
    let action: Decision = "agent";
    if (this.decide) {
      const request = (this.deciding = new AbortController());
      const signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(this.firstDecision ? 3500 : 1500),
      ]);
      // First use includes loading the provider and obtaining credentials.
      this.firstDecision = false;
      try {
        // ADC or vault lookup may not accept a signal. Bound the entire wait.
        action = await Promise.race([
          this.decide(text, signal, controls),
          new Promise<never>((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          ),
        ]);
      } catch {
        if (!request.signal.aborted)
          this.notify({
            type: "status",
            text: "Voice decision unavailable · using chat",
          });
      }
      if (request.signal.aborted) return;
      this.deciding = undefined;
    }
    if (action === "cancel" || action === "off")
      return this.notify({ type: "final", text, command: action });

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
    this.pending = { text, window, frame, action, at: Date.now() };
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
    this.deciding?.abort();
    this.deciding = undefined;
    this.observed = undefined;
    this.window.stop();
    this.vision.stop();
    this.speech.stop();
    this.playing = false;
    this.pending = undefined;
    this.readback = false;
  }
}
