import { createTranscription } from "../transcription/index.js";
import type { TranscriptionSession } from "../transcription/types.js";
import { Endpoint } from "./audio/endpoint.js";
import type { AudioFrame, AudioInput } from "./audio/input.js";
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
        emit: (type, text) =>
          this.emit(
            type,
            type === "partial" ? (this.endpoint?.caption(text) ?? text) : text,
          ),
        signal,
        fail: this.stop,
      });
      if (signal.aborted) {
        this.engine.stop();
        return;
      }
      const listening = () =>
        [
          "Listening",
          modelLabel(this.model),
          this.engine?.device?.toUpperCase(),
          this.model.options.transport === "file" && "captions after speech",
        ]
          .filter(Boolean)
          .join(" · ");
      const ready = () => {
        if (!capture.signal.aborted)
          this.output({ type: "status", text: listening(), listening: true });
      };
      const endpoint = (this.endpoint = new Endpoint(
        this.engine,
        (type, text) => {
          if (type === "speech") touch();
          this.emit(type, text);
        },
        capture.signal,
      ));
      // Keep draining the recorder while a provider confirms a segment.
      // Only one commit can own the connection at a time.
      const queued: AudioFrame[] = [];
      let pending: Promise<void> | undefined;
      const complete = async (commit: Promise<void>) => {
        touch();
        deadline = setTimeout(
          () => this.stop(Error("Transcription timed out. Please repeat.")),
          endpoint.long ? 30000 : (this.engine?.commitTimeoutMs ?? 4500),
        );
        try {
          await commit;
        } finally {
          clearTimeout(deadline);
        }
        if (!endpoint.continuing) ready();
      };
      const drain = async (commit: Promise<void>) => {
        try {
          await complete(commit);
          // Release consumed audio between commits, even if another turn
          // arrives before we have caught up with the recorder.
          while (queued.length && !capture.signal.aborted) {
            const frame = queued.shift()!;
            const next = endpoint.frame(frame.samples, frame.speech);
            if (next) await complete(next);
          }
        } catch (error) {
          this.stop(
            error instanceof Error ? error : Error("Voice unavailable."),
          );
        } finally {
          queued.length = 0;
          pending = undefined;
        }
      };
      touch();
      for await (const frame of input(capture.signal, ready)) {
        if (capture.signal.aborted) break;
        if (pending) {
          queued.push(frame);
          continue;
        }
        const commit = endpoint.frame(frame.samples, frame.speech);
        if (commit) pending = drain(commit);
      }
      await pending;
      if (!capture.signal.aborted) {
        const last = endpoint.finish();
        if (last) await complete(last);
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
