import type { TranscriptionSession } from "../../transcription/types.js";

// 16 kHz mono, 20 ms frames. Keep the onset even when a syllable ramps up slowly.
export class Endpoint {
  private prefix: Int16Array[] = [];
  private loud = 0;
  private quiet = 0;
  private active = false;
  private count = 0;

  partial = "";
  constructor(
    private engine: TranscriptionSession,
    private emit: (
      type: "speech" | "quiet" | "status" | "empty" | "final",
      text: string,
    ) => void,
  ) {}
  frame(frame: Int16Array, speech: boolean) {
    if (!this.active) {
      this.prefix.push(frame);
      if (this.prefix.length > 12) this.prefix.shift();

      this.loud = speech ? this.loud + 1 : 0;
      if (this.loud < 3) return;
      this.active = true;
      this.emit("speech", "Hearing you…");
      for (const f of this.prefix) this.engine.send(f);
      this.prefix = [];
    } else this.engine.send(frame);
    this.count++;
    this.quiet = speech ? 0 : this.quiet + 1;
    if (this.quiet === 3) this.emit("quiet", "");
    // Use acoustic silence for all languages. Interim captions may be absent.
    if (this.count >= 1500)
      throw Error(
        "Voice paused after 30 seconds of continuous sound. Repeat a shorter request.",
      );
    // Allow list items and short hesitations to stay in one utterance.
    if (this.quiet < 34) return;
    this.emit("status", "Finishing…");
    return this.engine.commit().then((text) => {
      const final = text.trim();
      this.active = false;
      this.loud = this.count = this.quiet = 0;
      const unconfirmed = this.partial.trim() && !final;
      this.partial = "";
      this.emit(
        final ? "final" : "empty",
        unconfirmed ? "Speech not confirmed · please repeat" : final,
      );
    });
  }
}
