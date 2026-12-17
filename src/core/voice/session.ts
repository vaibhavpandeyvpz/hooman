import { createTranscription } from "../transcription/index.js";
import type { TranscriptionSession } from "../transcription/types.js";
import { Endpoint } from "./audio/endpoint.js";
import type { AudioInput } from "./audio/input.js";
import type { VoiceEvent } from "./types.js";
import {
  modelLabel,
  type ResolvedTranscription,
} from "../transcription/settings.js";

// One model connection per worker. Each run owns its input stream and
// endpoint state. A parked local model can serve another run after reset.
export class VoiceSession {
  private readonly lifetime = new AbortController();
  private capture?: AbortController;
  private engine?: TranscriptionSession;
  private endpoint?: Endpoint;
  constructor(
    private model: ResolvedTranscription,
    private output: (event: VoiceEvent) => void,
    private open = createTranscription,
  ) {}
  private emit = (type: VoiceEvent["type"], text: string) => {
    if (!this.capture || this.capture.signal.aborted) return;
    if (type === "partial") {
      if (!this.endpoint || this.endpoint.partial === text) return;
      this.endpoint.partial = text;
    }
    this.output({ type, text });
  };
  async run(input: AudioInput) {
    if (this.capture) throw Error("Microphone already active.");
    const { signal } = this.lifetime;
    signal.throwIfAborted();
    const capture = (this.capture = new AbortController());
    let idle: NodeJS.Timeout | undefined, deadline: NodeJS.Timeout | undefined;
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(
        () =>
          this.stop(Error("Microphone off after five minutes of inactivity.")),
        300000,
      );
    };
    try {
      this.engine ??= await this.open(this.model, {
        emit: this.emit,
        signal,
        fail: this.stop,
      });
      if (signal.aborted) {
        this.engine.stop();
        return;
      }
      const { device } = this.engine;
      const listening = [
        "Listening",
        modelLabel(this.model),
        device?.toUpperCase(),
        this.model.options.transport === "file" && "captions after speech",
      ]
        .filter(Boolean)
        .join(" · ");
      const ready = () => {
        if (!capture.signal.aborted)
          this.output({ type: "status", text: listening, listening: true });
      };
      const endpoint = (this.endpoint = new Endpoint(
        this.engine,
        (type, text) => {
          if (type === "speech") touch();
          this.emit(type, text);
        },
      ));
      touch();
      for await (const { samples, speech } of input(capture.signal, ready)) {
        if (capture.signal.aborted) break;
        const pending = endpoint.frame(samples, speech);
        if (!pending) continue;
        deadline = setTimeout(
          () => this.stop(Error("Transcription timed out. Please repeat.")),
          // Short first utterances can finish while the CPU decoder is loading.
          this.engine.loading ? 15000 : 4500,
        );
        await pending;
        clearTimeout(deadline);
        ready();
      }
      if (!signal.aborted) await this.engine.reset?.();
    } catch (error) {
      this.stop(error instanceof Error ? error : Error("Voice unavailable."));
    } finally {
      clearTimeout(idle);
      clearTimeout(deadline);
      this.endpoint = undefined;
      this.capture = undefined;
    }
  }
  pause() {
    this.capture?.abort();
  }
  stop = (error?: Error) => {
    if (this.lifetime.signal.aborted) return;
    if (error) this.output({ type: "error", text: error.message });
    this.pause();
    this.lifetime.abort(error);
    this.engine?.stop();
  };
  get reusable() {
    return !!this.engine?.reset;
  }
  get stopped() {
    return this.lifetime.signal.aborted;
  }
}
