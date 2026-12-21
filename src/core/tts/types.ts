import type { resolveTts } from "./settings.js";

export type Settings = ReturnType<typeof resolveTts>;
// All PCM backends return mono signed 16-bit little-endian PCM at 24 kHz.
export type Synthesize = ((
  text: string,
  signal: AbortSignal,
) => AsyncIterable<Uint8Array>) & {
  prepare?: Player["prepare"];
  close?(): Promise<void>;
};
export interface Player {
  prepare?(signal: AbortSignal, status: (text: string) => void): Promise<void>;
  warm?(): void;
  play(text: string, done: (ok: boolean) => void): void;
  interrupt(): void;
  stop(): void;
}

export type Reference = (pcm: Uint8Array | null) => void;
