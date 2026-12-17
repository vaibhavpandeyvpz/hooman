import { windowsSystemPath } from "../../utils/paths.js";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { spawn, type ChildProcess } from "node:child_process";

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

// One SAPI instance for a listening session. The parent sends one line at a
// time and waits for acknowledgement before sending the next. 16 = plain text.
const sapi = `
$ErrorActionPreference = 'Stop'
$voice = New-Object -ComObject SAPI.SpVoice
while ($null -ne ($line = [Console]::ReadLine())) {
  $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))
  [void]$voice.Speak($text, 16)
  [Console]::WriteLine('done')
}
`;

type Launch = (
  command: string,
  args: string[],
  persistent: boolean,
) => ChildProcess;
const launch: Launch = (command, args, persistent) =>
  spawn(command, args, {
    stdio: ["pipe", persistent ? "pipe" : "ignore", "ignore"],
    windowsHide: true,
  });

export class SpeechOutput {
  private child?: ChildProcess;
  private done?: (ok: boolean) => void;
  private recent = "";
  private until = 0;

  constructor(
    private platform: NodeJS.Platform = process.platform,
    private start: Launch = launch,
    private installed: (path: string) => boolean = existsSync,
  ) {}

  private open() {
    const windows = this.platform === "win32",
      mac = this.platform === "darwin";
    const command = windows
      ? windowsSystemPath("WindowsPowerShell", "v1.0", "powershell.exe")
      : mac
        ? "/usr/bin/say"
        : this.installed("/usr/bin/espeak-ng")
          ? "/usr/bin/espeak-ng"
          : "/usr/bin/espeak";
    const args = windows
      ? ["-NoProfile", "-NonInteractive", "-Command", sapi]
      : mac
        ? ["-f", "-"]
        : ["--stdin"];
    const child = (this.child = this.start(command, args, windows));
    const closed = (ok: boolean) => {
      if (this.child !== child) return;
      this.child = undefined;
      this.done?.(ok);
    };
    child.once("error", () => closed(false));
    child.once("exit", (code) => closed(!windows && code === 0));
    child.stdin?.on("error", () => {
      closed(false);
      child.kill();
    });
    if (windows && child.stdout) {
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (this.child === child && line === "done") this.done?.(true);
      });
    }
    return child;
  }

  warm() {
    if (!this.child && this.platform === "win32") this.open();
  }

  interrupt() {
    if (!this.done) return;
    this.done = undefined;
    this.until = Date.now() + 1800;
    // Killing an active synthesizer flushes its native audio buffer immediately.
    this.child?.kill();
    this.child = undefined;
  }
  stop() {
    this.interrupt();
    this.child?.kill();
    this.child = undefined;
    this.recent = "";
    this.until = 0;
  }
  echo(text: string) {
    return (
      (!!this.done || Date.now() < this.until) &&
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
    const child = this.child ?? this.open();
    this.recent = line;
    this.done = (ok) => {
      this.done = undefined;
      this.until = Date.now() + 800;
      if (ok) onPlayback?.(false);
      else onFailure();
    };
    onPlayback?.(true);
    if (this.platform === "win32")
      child.stdin?.write(Buffer.from(line).toString("base64") + "\n");
    else child.stdin?.end(line + "\n");
  }
}
