import { windowsSystemPath } from "../../utils/paths.js";
import { spawn, type ChildProcess } from "node:child_process";

// Never pipe model output into a shell, SAPI markup, or command arguments.
export function spokenSummary(text: string) {
  const plain = text.trim();
  if (
    !plain ||
    /\x60\x60\x60|https?:|www\.|\b(?:password|passcode|token|api[ _-]?key|secret|otp)\b|[A-Za-z0-9_-]{28}|\d{5}|[<>@]/i.test(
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
    s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const input = words(heard),
    output = words(spoken);
  if (!input.length || !output.length) return false;
  return input.filter((w) => output.includes(w)).length / input.length >= 0.8;
}

export class SpeechOutput {
  private child?: ChildProcess;
  private recent = "";
  private until = 0;
  private startup?: ChildProcess;
  private windowsVoice() {
    const command = windowsSystemPath(
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const script =
      "$ErrorActionPreference='Stop'; $v=New-Object -ComObject SAPI.SpVoice; $line=[Console]::ReadLine(); if($line){$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)); [void]$v.Speak($s,16)}";
    const child = spawn(
      command,
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { stdio: ["pipe", "ignore", "ignore"], windowsHide: true },
    );
    child.stdin.on("error", () => {});
    child.on("error", () => {
      if (this.startup === child) this.startup = undefined;
    });
    return child;
  }
  warm() {
    if (!this.startup && process.platform === "win32")
      this.startup = this.windowsVoice();
  }
  interrupt() {
    if (this.child) {
      this.child.kill();
      this.child = undefined;
      this.until = Date.now() + 1800;
    }
  }
  stop() {
    this.interrupt();
    this.startup?.kill();
    this.startup = undefined;
    this.recent = "";
    this.until = 0;
  }
  echo(text: string) {
    return (
      (this.child || Date.now() < this.until) &&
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
    const win = process.platform === "win32",
      mac = process.platform === "darwin";
    const child = win
      ? (this.startup ?? this.windowsVoice())
      : spawn(
          mac ? "/usr/bin/say" : "/usr/bin/espeak",
          mac ? ["-f", "-"] : ["--stdin"],
          { stdio: ["pipe", "ignore", "ignore"] },
        );
    this.startup = undefined;
    this.child = child;
    this.recent = line;
    onPlayback?.(true);
    const done = (ok: boolean) => {
      if (this.child !== child) return;
      this.child = undefined;
      this.until = Date.now() + 800;
      if (!ok) onFailure();
      else onPlayback?.(false);
    };
    child.once("error", () => done(false));
    child.once("exit", (code) => done(code === 0));
    child.stdin?.on("error", () => done(false));
    child.stdin?.end(
      (win ? Buffer.from(line).toString("base64") : line) + "\n",
    );
  }
}
