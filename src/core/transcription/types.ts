import { z } from "zod";
import type { ResolvedTranscription } from "./settings.js";

export const TranscriptionSchema = z.strictObject({
  name: z.string().min(1),
  provider: z.string().min(1),
  engine: z.enum(["deepgram", "google-cloud"]).optional(),
  options: z.record(z.string(), z.union([z.string(), z.number().int()])),
  default: z.boolean().default(false),
});

export type Transcription = z.infer<typeof TranscriptionSchema>;

// Only the endpoint can confirm a transcript or signal speech onset.
export type Emit = (type: "partial" | "status", text: string) => void;
export type Options = ResolvedTranscription["options"];
export type TranscriptionContext = {
  headers?: Record<string, string>;
  signal: AbortSignal;
  emit: Emit;
  fail(error: Error): void;
};

// One connection spans multiple utterances. The input is 16 kHz mono PCM16.
// Providers publish interim text through emit and return only confirmed text on commit.
export interface TranscriptionSession {
  readonly device?: string;
  /** Optional deadline for a short segment on a slower decoder. */
  readonly commitTimeoutMs?: number;
  send(frame: Int16Array): void;
  commit(): Promise<string>;
  stop(): void;
  reset?(): Promise<void> | void;
}
export interface TranscriptionProvider {
  create(
    options: Options,
    context: TranscriptionContext,
  ): Promise<TranscriptionSession>;
}
