import { windowsSystemPath } from "../../utils/paths.js";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { spawn, type ChildProcess } from "node:child_process";

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { CloudPlayer } from "./cloud.js";
import type { Player, Reference } from "../types.js";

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
  if (RENDER_PCM) {
    $stream = New-Object -ComObject SAPI.SpMemoryStream
    $stream.Format.Type = 26
    $voice.AllowAudioOutputFormatChangesOnNextSet = $false
    $voice.AudioOutputStream = $stream
    [void]$voice.Speak($text, 16)
    [Console]::WriteLine([Convert]::ToBase64String($stream.GetData()))
  } else {
    [void]$voice.Speak($text, 16)
    [Console]::WriteLine('done')
  }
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
function windowsBackend(
  { voice = "", speed = 1 }: NativeOptions,
  render: boolean,
) {
  // Encode the name as data. Only the fixed script and numeric rate are executable.
  const script = sapi
    .replace("RENDER_PCM", render ? "$true" : "$false")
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
    private onPcm?: (pcm: Buffer) => void,
  ) {}

  private open() {
    const windows = this.platform === "win32";
    const { command, args } = windows
      ? windowsBackend(this.settings, !!this.onPcm)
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
        if (this.child !== child) return;
        if (this.onPcm) this.onPcm(Buffer.from(line, "base64"));
        this.done?.(!!this.onPcm || line === "done");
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

// Render through the same speaker as cloud TTS so AEC gets precisely the
// audio being played. Keep Windows' SAPI instance warm between lines.
export function nativeWithReference(
  settings: NativeOptions,
  reference: Reference,
): Player {
  let audio: Buffer | undefined;
  const sapiPlayer = new NativePlayer(
    settings,
    "win32",
    launch,
    existsSync,
    (pcm) => {
      audio = pcm;
    },
  );
  const player = new CloudPlayer(
    async function* (text, signal) {
      if (process.platform !== "win32") {
        yield await renderWave(settings, text, signal);
        return;
      }
      const abort = () => sapiPlayer.interrupt();
      signal.addEventListener("abort", abort, { once: true });
      try {
        const ok = await new Promise<boolean>((resolve) => {
          signal.addEventListener("abort", () => resolve(false), {
            once: true,
          });
          sapiPlayer.play(text, resolve);
        });
        if (!ok || !audio) throw Error("Speech synthesis failed");
        yield audio;
      } finally {
        audio = undefined;
        signal.removeEventListener("abort", abort);
      }
    },
    true,
    undefined,
    reference,
  );
  return {
    warm: () => {
      if (process.platform === "win32") sapiPlayer.warm();
    },
    play: (line, done) => player.play(line, done),
    interrupt: () => player.interrupt(),
    stop: () => {
      player.stop();
      sapiPlayer.stop();
    },
  };
}

async function renderWave(
  settings: NativeOptions,
  text: string,
  signal: AbortSignal,
) {
  const mac = process.platform === "darwin";
  const { command, args } = mac
    ? macBackend(settings)
    : linuxBackend(settings, existsSync);
  // say needs a seekable destination for the WAV header.
  const directory = mac
    ? await mkdtemp(join(tmpdir(), "hooman-speech-"))
    : undefined;
  try {
    const path = directory && join(directory, "speech.wav");
    if (path)
      args.unshift(
        "-o",
        path,
        "--file-format=WAVE",
        "--data-format=LEI16@24000",
      );
    else args.unshift("--stdout");
    const child = spawn(command, args, {
      signal,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stdin.on("error", () => child.kill());
    const closed = once(child, "close");
    child.stdin.end(text + "\n");
    const [code] = await closed;
    if (code !== 0) throw Error("Speech synthesis failed");
    return waveToPcm(path ? await readFile(path) : Buffer.concat(chunks));
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

export function waveToPcm(wav: Buffer) {
  let rate = 0;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    offset += 8;
    if (
      id === "fmt " &&
      wav.readUInt16LE(offset) === 1 &&
      wav.readUInt16LE(offset + 2) === 1 &&
      wav.readUInt16LE(offset + 14) === 16
    )
      rate = wav.readUInt32LE(offset + 4);
    if (id === "data" && rate >= 8000 && rate <= 48000) {
      const data = wav.subarray(offset, offset + size);
      if (rate === 24000) return data;
      const count = Math.floor(data.length / 2);
      const pcm = Buffer.alloc(2 * Math.floor((count * 24000) / rate));
      for (let i = 0; i < pcm.length / 2; i++) {
        const pos = (i * rate) / 24000;
        const n = Math.floor(pos);
        const a = data.readInt16LE(2 * n);
        const b = data.readInt16LE(2 * Math.min(count - 1, n + 1));
        pcm.writeInt16LE(Math.round(a + (b - a) * (pos - n)), 2 * i);
      }
      return pcm;
    }
    offset += size + (size & 1);
  }
  throw Error("Unsupported speech audio");
}
