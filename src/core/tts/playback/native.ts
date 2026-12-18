import { windowsSystemPath } from "../../utils/paths.js";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { spawn, type ChildProcess } from "node:child_process";

import type { Player } from "../types.js";

// One SAPI instance for a listening session. The parent sends one line at a
// time and waits for acknowledgement before sending the next. 16 = plain text.
const sapi = `
$ErrorActionPreference = 'Stop'
$voice = New-Object -ComObject SAPI.SpVoice
$name = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('VOICE_NAME'))
if ($name) {
  $selected = $voice.GetVoices() | Where-Object { $_.GetDescription() -eq $name } | Select-Object -First 1
  if (!$selected) { exit 1 }
  $voice.Voice = $selected
}
$voice.Rate = VOICE_RATE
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

type NativeOptions = { voice?: string; speed?: number };
function windowsBackend({ voice = "", speed = 1 }: NativeOptions) {
  // Encode the name as data. Only the fixed script and numeric rate are executable.
  const script = sapi
    .replace("VOICE_NAME", Buffer.from(voice).toString("base64"))
    .replace("VOICE_RATE", String(Math.round(6 * Math.log2(speed))));
  return {
    command: windowsSystemPath("WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoProfile", "-NonInteractive", "-Command", script],
  };
}
function macBackend({ voice, speed }: NativeOptions) {
  return {
    command: "/usr/bin/say",
    args: [
      ...(voice ? ["-v", voice] : []),
      ...(speed ? ["-r", String(Math.round(175 * speed))] : []),
      "-f",
      "-",
    ],
  };
}
function linuxBackend(
  { voice, speed }: NativeOptions,
  installed: (path: string) => boolean,
) {
  return {
    command: installed("/usr/bin/espeak-ng")
      ? "/usr/bin/espeak-ng"
      : "/usr/bin/espeak",
    args: [
      ...(voice ? ["-v", voice] : []),
      ...(speed ? ["-s", String(Math.round(175 * speed))] : []),
      "--stdin",
    ],
  };
}
export class NativePlayer implements Player {
  private child?: ChildProcess;
  private done?: (ok: boolean) => void;

  constructor(
    private settings: NativeOptions = {},
    private platform: NodeJS.Platform = process.platform,
    private start: Launch = launch,
    private installed: (path: string) => boolean = existsSync,
  ) {}

  private open() {
    const windows = this.platform === "win32";
    const { command, args } = windows
      ? windowsBackend(this.settings)
      : this.platform === "darwin"
        ? macBackend(this.settings)
        : linuxBackend(this.settings, this.installed);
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

    // Killing an active synthesizer flushes its native audio buffer immediately.
    this.child?.kill();
    this.child = undefined;
  }
  stop() {
    this.interrupt();
    this.child?.kill();
    this.child = undefined;
  }
  play(line: string, done: (ok: boolean) => void) {
    const child = this.child ?? this.open();
    this.done = (ok) => {
      this.done = undefined;
      done(ok);
    };
    if (this.platform === "win32")
      child.stdin?.write(Buffer.from(line).toString("base64") + "\n");
    else child.stdin?.end(line + "\n");
  }
}
