import { NativePlayer } from "../../tts/playback/native.js";
import type { Player } from "../../tts/types.js";

// Never pipe model output into a shell, SAPI markup, or command arguments.
export function spokenSummary(text: string) {
  const plain = text.trim();
  if (
    !plain ||
    /\x60\x60\x60|https?:|www\.|\b(?:password|passcode|token|api[ _-]?key|secret|otp)\b|[A-Za-z0-9_-]{28}|\p{Nd}{5}|[<>@]|\[\[|[\p{Bidi_Control}]/iu.test(
      plain,
    )
  )
    return "";
  const clean = plain
    .replace(/[*_#`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= 180) return clean;
  const first = new Intl.Segmenter(undefined, { granularity: "sentence" })
    .segment(clean)
    [Symbol.iterator]()
    .next()
    .value?.segment.trim();
  return first && first.length <= 180 ? first : "";
}

export function resemblesPlayback(heard: string, spoken: string) {
  const words = (s: string): string[] =>
    s
      .normalize("NFC")
      .toLowerCase()
      .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const input = words(heard),
    output = words(spoken);
  if (!input.length || !output.length) return false;
  return input.filter((w) => output.includes(w)).length / input.length >= 0.8;
}

export class SpeechOutput {
  private recent = "";
  private until = 0;
  private active = false;
  constructor(private player: Player = new NativePlayer()) {}
  warm() {
    this.player.warm?.();
  }
  interrupt() {
    if (!this.active) return;
    this.active = false;
    this.until = Date.now() + 1800;
    this.player.interrupt();
  }
  stop() {
    this.interrupt();
    this.player.stop();
    this.recent = "";
    this.until = 0;
  }
  echo(text: string) {
    return (
      (this.active || Date.now() < this.until) &&
      resemblesPlayback(text, this.recent)
    );
  }
  speak(
    text: string,
    onFailure: () => void,
    onPlayback?: (active: boolean) => void,
  ) {
    const line = spokenSummary(text);
    if (!line) return;
    this.interrupt();
    this.recent = line;
    this.active = true;
    onPlayback?.(true);
    this.player.play(line, (ok) => {
      this.active = false;
      this.until = Date.now() + 800;
      if (ok) onPlayback?.(false);
      else onFailure();
    });
  }
}
