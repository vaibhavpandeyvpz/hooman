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
import { modelLabel } from "../transcription/settings.js";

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
    interaction?: VoiceInteraction;
    steering: ChatTurnSteeringController;
  };
  private deadline?: NodeJS.Timeout;
  constructor(
    private readonly audio: Pick<
      AudioWorker,
      "start" | "pause" | "dispose"
    > = new AudioWorker(),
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
        clearTimeout(this.deadline);
        if (running()) steering.holdSpeech();
        return;
      case "empty":
        steering.releaseSpeech();
        return;
      case "error":
        if (steering.hearing) cancel();
        return;
      case "final": {
        if (event.command === "off") return this.stop();
        if (event.command === "cancel") {
          cancel();
          return steering.releaseSpeech();
        }
        // ACP sends corrections back asynchronously. Cancel if the client
        // disappears before queuing the correction for this particular hold.
        const hold = steering.hearing;
        if (hold)
          this.deadline = setTimeout(() => {
            if (steering.hearing === hold) cancel();
          }, 3000);
      }
    }
  }

  start(options: VoiceStart) {
    const { owner, notify, steering, test, images } = options;
    if (this.active) throw Error("Microphone already active.");
    // Workspace overrides must never select a microphone destination.
    const config = this.load();
    const model = runtimeModel(config.defaultTranscription, config);
    const dispatch = (event: VoiceEvent) => {
      if (!test) this.steer(event, options);
      else if (event.type === "final") this.stop();
      if (event.type === "error") this.dispose();
      notify(event);
    };
    const interaction = test
      ? undefined
      : new VoiceInteraction(config.voice, dispatch, {
          images,
          speech: new SpeechOutput(
            createPlayer(config.voice.tts, config.providers),
          ),
          scan: async (w, signal) => {
            if (options.running() || !options.canObserveControls?.()) return [];
            return readControls(w, signal);
          },
          decide: config.voice.decision
            ? this.decider(config.voice.decision, config.providers)
            : undefined,
        });
    const current = { owner, interaction, steering };
    this.current = current;
    steering.listening = !test;
    try {
      notify({ type: "status", text: "Starting · " + modelLabel(model) });
      if (this.current !== current) return;
      this.audio.start(model, (event) => {
        if (this.current !== current) return;
        if (interaction) interaction.event(event);
        else if (event.type !== "quiet") dispatch(event);
      });
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  stop() {
    clearTimeout(this.deadline);
    this.current?.steering.endVoice();
    this.current?.interaction?.stop();
    this.current = undefined;
    this.audio.pause();
  }
  dispose() {
    this.audio.dispose();
    this.stop();
  }
}
