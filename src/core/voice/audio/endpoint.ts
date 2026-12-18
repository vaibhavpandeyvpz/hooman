import type { TranscriptionSession } from "../../transcription/types.js";

// 16 kHz mono, 20 ms per frame. Provider boundaries are independent of
// conversation turns. Prefer a short pause, then look for a low-energy cut.
const preferPause = 20 * 50;
const searchStart = 26 * 50;
const segmentLimit = 28 * 50;
const endSilence = 34;

function energy(frame: Int16Array) {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return sum;
}

// Pick the centre of the quietest 60 ms, not a single sample minimum.
// Partition the PCM exactly once. Text matching can erase intentional repeats.
function quietestCut(frames: Int16Array[], start: number, end: number) {
  let best = Infinity,
    cut = start;
  const levels: number[] = [];
  for (let i = start; i < end; i++) {
    const sum = energy(frames[i]!);
    levels.push(sum);
    const n = levels.length;
    if (n < 3) continue;
    const total = sum + levels[n - 2]! + levels[n - 3]!;
    if (total < best) {
      best = total;
      cut = i - 1;
    }
  }
  return cut;
}

export class Endpoint {
  private prefix: Int16Array[] = [];
  private loud = 0;
  private quiet = 0;
  private active = false;
  private segment: Int16Array[] = [];
  private sent = 0;
  private silence = 0;
  private boundary = 0;
  private confirmed = "";
  partial = "";

  constructor(
    private engine: TranscriptionSession,
    private emit: (
      type: "speech" | "quiet" | "status" | "empty" | "final" | "partial",
      text: string,
    ) => void,
    private signal?: AbortSignal,
  ) {}

  caption(text: string) {
    if (!this.confirmed) return text;
    return text.trim()
      ? this.confirmed + " " + text.trimStart()
      : this.confirmed;
  }
  get continuing() {
    return this.active;
  }
  get long() {
    return !!this.confirmed || this.segment.length >= preferPause;
  }
  private flush(until = this.segment.length) {
    while (this.sent < until) this.engine.send(this.segment[this.sent++]!);
  }

  frame(frame: Int16Array, speech: boolean) {
    if (!this.active) {
      this.prefix.push(frame);
      if (this.prefix.length > 12) this.prefix.shift();
      this.loud = speech ? this.loud + 1 : 0;
      if (this.loud < 3) return;
      this.active = true;
      this.emit("speech", "Hearing you…");
      this.segment = this.prefix;
      this.prefix = [];
    } else this.segment.push(frame);

    this.quiet = speech ? 0 : this.quiet + 1;
    if (this.quiet === 3) this.emit("quiet", "");
    const size = this.segment.length;
    if (this.quiet >= endSilence) {
      this.emit("status", "Finishing…");
      return this.commit(size);
    }
    // VAD can turn off during a soft syllable or stay on through a gap.
    // Look for 100 ms of low-energy PCM and cut inside that gap only
    // once speech resumes, so the last pause never creates an empty tail.
    if (size > preferPause) {
      if (energy(frame) < frame.length * 50 * 50) {
        this.silence++;
      } else {
        if (this.silence >= 5)
          this.boundary = size - 1 - Math.ceil(this.silence / 2);
        this.silence = 0;
        if (speech && this.boundary) return this.commit(this.boundary);
      }
    }
    if (size >= segmentLimit && speech)
      // Leave enough audio for a tail even if speech ends on the next frame.
      return this.commit(quietestCut(this.segment, this.sent, size - 25));
    if (size <= searchStart && !this.silence && !this.boundary) this.flush();
  }

  finish() {
    if (this.active) return this.commit(this.segment.length);
  }

  private async commit(cut: number) {
    const more = cut < this.segment.length;
    this.flush(cut);
    let text = (await this.engine.commit()).trim();
    if (this.signal?.aborted) return;
    if (!text && this.long) {
      // Retry an unconfirmed segment once on the same session. Never act on
      // a partial instruction (for example one missing a spoken negation).
      this.sent = 0;
      this.flush(cut);
      text = (await this.engine.commit()).trim();
      if (this.signal?.aborted) return;
      if (!text)
        throw Error(
          "Part of the speech was not confirmed. Nothing was submitted. Please repeat.",
        );
    }
    const final = this.caption(text);
    const unconfirmed = this.partial.trim() && !text;
    this.segment = this.segment.slice(cut);
    this.sent = this.silence = this.boundary = 0;
    if (more) {
      this.confirmed = final;
      this.emit("partial", final);
      this.flush();
      return;
    }
    this.confirmed = "";
    this.partial = "";
    this.active = false;
    this.loud = this.quiet = 0;
    this.emit(
      final ? "final" : "empty",
      unconfirmed ? "Speech not confirmed · please repeat" : final,
    );
  }
}
