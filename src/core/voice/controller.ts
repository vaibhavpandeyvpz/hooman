import { createPlayer } from "../tts/index.js";
import { SpeechOutput } from "./audio/output.js";
import { readControls } from "../vision/controls.js";
import { createDecider } from "../decisions/index.js";
import type { ChatTurnSteeringController } from "../agent/turn-steering.js";
import { Config } from "../config.js";
import { configJsonPath } from "../utils/paths.js";
import { runtimeModel } from "../transcription/credentials.js";
import { AudioWorker } from "./audio/client.js";
import { VoiceInteraction } from "./interaction.js";
import type { VoiceEvent } from "./types.js";

interface VoiceStart {
  owner: string;
  test?: boolean;
  images?: boolean;
  steering: ChatTurnSteeringController;
  running(): boolean;
  canObserveControls?(): boolean;
  cancel(): void;
  notify(event: VoiceEvent): void;
}

export class VoiceController {
  private current?: {
    owner: string;
    lifetime: AbortController;
    interaction?: VoiceInteraction;
    steering: ChatTurnSteeringController;
  };
  private idle?: NodeJS.Timeout;
  private deadline?: NodeJS.Timeout;
  constructor(
    private readonly audio: Pick<AudioWorker, "start" | "pause" | "dispose"> &
      Partial<Pick<AudioWorker, "reference">> = new AudioWorker(),
    private readonly load: () => Pick<
      Config,
      "defaultTranscription" | "providers" | "voice"
    > = () => new Config(configJsonPath()),
    private readonly decider = createDecider,
  ) {}

  get active() {
    return !!this.current;
  }
  owns(id: string) {
    return this.current?.owner === id;
  }
  session(id: string) {
    return this.owns(id) ? this.current?.interaction : undefined;
  }

  private steer(event: VoiceEvent, { steering, running, cancel }: VoiceStart) {
    switch (event.type) {
      case "speech":
        steering.beginSpeech(running());
        return;
      case "empty":
        steering.finishSpeech(false);
        return;
      case "error":
        if (steering.hearing) cancel();
        return;
      case "final": {
        if (event.command === "off") return this.stop();
        if (event.command === "cancel") {
          cancel();
          return steering.finishSpeech(false);
        }
        // ACP sends corrections back asynchronously. Cancel if the client
        // disappears before queuing the correction for this particular hold.
        const hold = steering.hearing;
        steering.expectSpeechDelivery();
        if (hold) {
          clearTimeout(this.deadline);
          this.deadline = setTimeout(() => {
            if (steering.hearing === hold && steering.awaitingSpeechDelivery)
              cancel();
          }, 3000);
        }
      }
    }
  }

  start(options: VoiceStart) {
    const { owner, notify, steering, test, images } = options;
    if (this.active) throw Error("Microphone already active.");
    // Workspace overrides must never select a microphone destination.
    const config = this.load();
    const model = runtimeModel(config.defaultTranscription, config);
    let captioned = false;
    const dispatch = (event: VoiceEvent) => {
      if (!test) this.steer(event, options);
      else if (event.type === "final") this.stop();
      if (event.type === "error") this.dispose();
      if (test && event.type === "status" && event.text === "Finishing…")
        return;
      if (test && event.listening) event = { ...event, text: "Listening" };
      // Onset and silence control tool execution, not the caption.
      if (event.type === "final") return notify(event);
      if (event.type === "empty" && !event.text) return;
      clearTimeout(this.idle);
      if (event.type === "speech") return;
      if (event.listening && captioned) {
        this.idle = setTimeout(() => {
          captioned = false;
          notify(event);
        }, 1800);
        return;
      }
      if (event.type === "partial" || event.type === "empty") captioned = true;
      notify(event);
    };
    const player = test
      ? undefined
      : createPlayer(config.voice.tts, config.providers, (pcm) =>
          this.audio.reference?.(pcm),
        );
    const interaction = !player
      ? undefined
      : new VoiceInteraction(config.voice, dispatch, {
          images,
          speech: new SpeechOutput(player),
          scan: async (w, signal) => {
            if (options.running() || !options.canObserveControls?.()) return [];
            return readControls(w, signal);
          },
          decide: config.voice.decision
            ? this.decider(config.voice.decision, config.providers)
            : undefined,
        });
    const current = {
      owner,
      interaction,
      steering,
      lifetime: new AbortController(),
    };
    this.current = current;
    steering.listening = !test;
    try {
      notify({ type: "status", text: "Starting…" });
      if (this.current !== current) return;
      const start = () => {
        if (this.current !== current) return;
        this.audio.start(model, (event) => {
          if (this.current !== current) return;
          if (interaction) interaction.event(event);
          else if (event.type !== "quiet") dispatch(event);
        });
      };
      if (player?.prepare && config.voice.readback !== false) {
        void player
          .prepare(current.lifetime.signal, (text) => {
            if (this.current === current) dispatch({ type: "status", text });
          })
          .then(start)
          .catch((error) => {
            if (this.current === current)
              dispatch({
                type: "error",
                text:
                  error instanceof Error
                    ? error.message
                    : "Could not prepare spoken replies.",
              });
          });
      } else start();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  stop() {
    clearTimeout(this.idle);
    clearTimeout(this.deadline);
    this.current?.lifetime.abort();
    this.current?.steering.endVoice();
    this.current?.interaction?.stop();
    this.audio.pause();
    this.current = undefined;
  }
  dispose() {
    this.audio.dispose();
    this.stop();
  }
}
