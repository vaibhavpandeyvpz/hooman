import type {
  RealtimeClientEvent,
  RealtimeServerEvent,
} from "openai/resources/realtime/realtime";
import type { TranscriptionContext, TranscriptionSession } from "./types.js";

function pcm24(frame: Int16Array) {
  const samples = new Int16Array((frame.length * 3) / 2);
  for (let i = 0, j = 0; i < frame.length; i += 2, j += 3) {
    const a = frame[i]!,
      b = frame[i + 1]!;
    samples[j] = a;
    samples[j + 1] = (a + 2 * b) / 3;
    samples[j + 2] = (2 * b + (frame[i + 2] ?? b)) / 3;
  }
  return Buffer.from(samples.buffer).toString("base64");
}

type Connection = {
  base: string;
  key?: string;
  model: string;
  language?: string;
  proxy?: boolean;
};
export async function realtime(
  { base, model, key, language, proxy = false }: Connection,
  { emit, signal, fail }: TranscriptionContext,
): Promise<TranscriptionSession> {
  const headers: Record<string, string> = key
    ? { Authorization: "Bearer " + key }
    : {};
  // The SDK realtime connector requires model or callID and forces wss.
  // Transcription needs intent=transcription and supports loopback ws proxies.
  const { WebSocket } = await import("ws");
  signal.throwIfAborted();
  const url = new URL(
    base.replace(/^http/, "ws") + "/v1/realtime?intent=transcription",
  );
  if (proxy) url.searchParams.set("model", model);
  const socket = new WebSocket(url, { headers, handshakeTimeout: 10000 });
  const ready = Promise.withResolvers<void>();
  const send = (data: RealtimeClientEvent) => socket.send(JSON.stringify(data));
  let pending: ReturnType<typeof Promise.withResolvers<string>> | undefined,
    committed: string | undefined;
  // Gatekeeper's Gemini Live adapter returns a completion directly after
  // commit, without an input_audio_buffer.committed acknowledgement.
  const directCompletion = proxy && /(?:^|[-/])gemini[-.]/i.test(model);
  const partials = new Map<string, string>();
  const completed = new Set<string>();
  let closed = false;
  const error = () => {
    if (closed || signal.aborted) return;
    closed = true;
    const e = Error(
      (proxy ? "LiteLLM" : "OpenAI") +
        " realtime transcription disconnected. Check credentials and model routing.",
    );
    ready.reject(e);
    pending?.reject(e);
    socket.terminate();
    fail(e);
  };
  socket.on("error", error).on("close", error);
  signal.addEventListener(
    "abort",
    () => {
      closed = true;
      ready.reject(signal.reason);
      pending?.reject(signal.reason);
      socket.terminate();
    },
    { once: true },
  );
  socket.on("open", () =>
    send({
      type: "session.update",
      session: {
        type: "transcription",
        audio: {
          input: {
            format: { type: "audio/pcm", rate: 24000 },
            turn_detection: null,
            transcription: {
              model: model,
              language: language || undefined,
            },
          },
        },
      },
    }),
  );
  socket.on("message", (raw) => {
    try {
      const e: RealtimeServerEvent | { type: "transcription_session.updated" } =
        JSON.parse(raw.toString());
      switch (e.type) {
        case "error":
          return error();
        case "session.updated":
        case "transcription_session.updated":
          ready.resolve();
          break;
        case "input_audio_buffer.committed":
          if (pending && !completed.has(e.item_id)) committed = e.item_id;
          break;
        case "conversation.item.input_audio_transcription.failed":
          return error();
        case "conversation.item.input_audio_transcription.delta": {
          if (completed.has(e.item_id)) break;
          const t = (partials.get(e.item_id) ?? "") + e.delta;
          partials.set(e.item_id, t);
          emit("partial", t);
          break;
        }
        case "conversation.item.input_audio_transcription.completed": {
          if (!pending || !e.item_id || completed.has(e.item_id)) return;
          if (committed ? committed !== e.item_id : !directCompletion) return;
          const transcript = e.transcript.trim();
          completed.add(e.item_id);
          const { resolve } = pending;
          pending = undefined;
          committed = undefined;
          partials.clear();
          resolve(transcript);
          break;
        }
      }
    } catch {
      error();
    }
  });
  const handshake = setTimeout(error, 15000);
  try {
    await ready.promise;
  } finally {
    clearTimeout(handshake);
  }
  return {
    send(f) {
      send({ type: "input_audio_buffer.append", audio: pcm24(f) });
    },
    commit() {
      pending = Promise.withResolvers<string>();
      send({ type: "input_audio_buffer.commit" });
      return pending.promise;
    },
    stop() {
      closed = true;
      pending?.reject(Error("Transcription closed."));
      socket.terminate();
    },
  };
}
