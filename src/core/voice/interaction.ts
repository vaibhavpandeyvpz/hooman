import { isVoiceAcknowledgement } from "../agent/voice-action.js";
import { SpeechCoordinator } from "./speech/coordinator.js";
import { readControls, type Control } from "../vision/controls.js";
import type { WindowInfo } from "../vision/window.js";
import type { AgentResultEvent, BeforeToolsEvent } from "@strands-agents/sdk";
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
  private readonly lifetime = new AbortController();
  private delivery?: Promise<void>;
  private readonly decide?: Decide;
  private pending: Utterance[] = [];
  private readonly coordinator: SpeechCoordinator;
  private readonly speech: SpeechOutput;
  private readonly window: WindowObservation;
  private readonly vision: Vision;
  private readonly visual: boolean;
  private readonly images: boolean;
  private readback = false;
  private deferred?: BeforeToolsEvent | AgentResultEvent;
  private playing = false;
  private ready: Extract<VoiceEvent, { type: "status" }> = {
    type: "status",
    text: "Listening",
  };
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
    this.coordinator = new SpeechCoordinator(
      speech,
      (active) => {
        this.playing = active;
        if (active)
          this.event({
            type: "status",
            text: "Reading aloud",
          });
        else if (!this.capturing) this.notify(this.ready);
      },
      () => {
        this.playing = false;
        this.event({
          type: "status",
          text: "Listening · speech output unavailable",
        });
      },
    );
  }

  event(e: VoiceEvent) {
    switch (e.type) {
      case "speech":
        this.observed = undefined;
        this.capturing = true;
        // Stop playback immediately, but noise alone must not disarm the turn.
        this.coordinator.interrupt();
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
        this.resume();
        break;
      case "final":
        return this.confirm(e.text);
      case "status":
        if (e.listening) return this.listening(e);
    }
    if (e.type === "status" && e.text === "Finishing…") return;
    this.notify(
      this.visual && !this.vision.failed && e.type !== "error"
        ? { ...e, screen: true }
        : e,
    );
  }

  private listening(e: Extract<VoiceEvent, { type: "status" }>) {
    if (this.visual) this.vision.start();
    const warning =
      this.settings.screenshot && (!this.images || this.vision.failed)
        ? "Screen unavailable"
        : "";
    e = {
      ...e,
      screen: this.visual && !this.vision.failed,
      text: warning || "Listening",
    };
    this.ready = e;
    if (!this.playing) this.notify(e);
  }

  private localReply(text: string, spoken = text) {
    this.notify({
      type: "empty",
      text: this.capturing ? "" : text,
      screen: this.visual && !this.vision.failed,
    });
    if (!this.capturing && this.settings.readback && spoken)
      this.coordinator.final(spoken);
    if (this.ready.listening && !this.capturing && !this.playing)
      this.notify(this.ready);
  }

  private async confirm(text: string) {
    this.capturing = false;
    const window = this.window.take();
    const controls =
      window && this.observed && Date.now() - this.observed.at < 2000
        ? this.observed.controls
        : [];
    this.observed = undefined;
    const frame = this.vision.take();
    // Snapshot each utterance before the next onset resets the observations.
    // Decisions may overlap, but deliver their results in microphone order.
    const echo = this.speech.echo(text);
    const overlap = this.readback;
    if (!echo) {
      this.readback = false;
      this.deferred = undefined;
    }
    const previous = this.delivery;
    const done = Promise.withResolvers<void>();
    this.delivery = done.promise;
    try {
      let action: Decision = "agent";
      if (this.decide && !echo) {
        const signal = AbortSignal.any([
          this.lifetime.signal,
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
          if (!this.lifetime.signal.aborted && !this.capturing)
            this.notify({
              type: "status",
              text: "Voice decision unavailable · using chat",
            });
        }
      }
      if (previous) await previous;
      if (this.lifetime.signal.aborted) return;
      if (echo) {
        this.resume();
        return this.localReply("Playback echo ignored", "");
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
      this.pending = this.pending.filter((u) => Date.now() - u.at <= 5000);
      this.pending.push({
        text,
        window,
        frame,
        action,
        overlap,
        at: Date.now(),
      });
      if (this.settings.readback) this.speech.warm();
      this.notify({ type: "final", text });
    } finally {
      done.resolve();
      if (this.delivery === done.promise) this.delivery = undefined;
    }
  }
  // Only the next matching prompt can consume this transcript and its context.
  prompt(
    text: string,
    agent?: Parameters<typeof voicePrompt>[1],
    images = false,
  ): { text: string; image?: Buffer } {
    const utterance = this.pending.shift();
    this.interrupt();
    if (
      !utterance ||
      text !== utterance.text ||
      Date.now() - utterance.at > 5000
    ) {
      this.pending = [];
      return { text };
    }
    this.readback = !!this.settings.readback;
    return voicePrompt(
      utterance,
      agent,
      this.vision,
      !!this.settings.screenshot,
      this.visual && images,
      this.readback && this.settings.speechMode === "progress",
    );
  }
  private resume() {
    if (this.capturing || !this.deferred) return;
    const event = this.deferred;
    this.deferred = undefined;
    this.output(event);
  }
  output(event: BeforeToolsEvent | AgentResultEvent) {
    if (!this.readback) return;
    if (this.capturing) {
      this.deferred = event;
      return;
    }
    if (event.type === "beforeToolsEvent") {
      if (this.settings.speechMode === "progress")
        this.coordinator.progress(event);
      return;
    }
    this.readback = false;
    if (
      this.settings.speechMode === "progress" &&
      isVoiceAcknowledgement(event.agent)
    )
      return;
    this.coordinator.finish(event);
  }
  interrupt() {
    this.deferred = undefined;
    this.readback = false;
    this.coordinator.interrupt();
  }
  stop() {
    this.lifetime.abort();
    this.deferred = undefined;
    this.observed = undefined;
    this.window.stop();
    this.vision.stop();
    this.coordinator.stop();
    this.playing = false;
    this.pending = [];
    this.readback = false;
  }
}
