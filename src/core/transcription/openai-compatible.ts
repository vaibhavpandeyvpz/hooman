import type {
  RealtimeClientEvent,
  RealtimeServerEvent,
} from "openai-voice/resources/realtime/realtime";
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
  customEndpoint?: boolean;
};
export async function realtime(
  { base, model, key, language, customEndpoint = false }: Connection,
  { emit, signal, fail, headers: customHeaders }: TranscriptionContext,
): Promise<TranscriptionSession> {
  const headers = new Headers(customHeaders);
  if (key && !headers.has("authorization"))
    headers.set("authorization", "Bearer " + key);
  // Custom endpoints can require both model and intent, which the SDK treats as mutually exclusive.
  const live = customEndpoint
    ? undefined
    : new (await import("openai-voice/realtime/ws")).OpenAIRealtimeWS(
        {
          intent: "transcription",
          options: { handshakeTimeout: 10000, headers: customHeaders },
        },
        { apiKey: key!, baseURL: base + "/v1" },
      );
  const url = new URL(
    base.replace(/^http/, "ws") + "/v1/realtime?intent=transcription",
  );
  url.searchParams.set("model", model);
  const socket =
    live?.socket ??
    new (await import("ws")).WebSocket(url, {
      headers: Object.fromEntries(headers),
      handshakeTimeout: 10000,
    });
  const ready = Promise.withResolvers<void>();
  const send = (data: RealtimeClientEvent) =>
    live ? live.send(data) : socket.send(JSON.stringify(data));
  let pending: ReturnType<typeof Promise.withResolvers<string>> | undefined,
    committed: string | undefined;
  const partials = new Map<string, string>();
  const completed = new Set<string>();
  let closed = false;
  const error = () => {
    if (closed || signal.aborted) return;
    closed = true;
    const e = Error(
      "OpenAI realtime transcription disconnected. Check credentials and model routing.",
    );
    ready.reject(e);
    pending?.reject(e);
    socket.terminate();
    fail(e);
  };
  live?.on("error", error);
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
  const receive = (
    e: RealtimeServerEvent | { type: "transcription_session.updated" },
  ) => {
    try {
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
          // Some gateways complete a pending turn without a commit acknowledgement.
          if (committed ? committed !== e.item_id : !customEndpoint) return;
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
  };
  if (live) live.on("event", receive);
  else
    socket.on("message", (raw) => {
      try {
        receive(JSON.parse(raw.toString()));
      } catch {
        error();
      }
    });
  if (signal.aborted) {
    closed = true;
    socket.terminate();
    signal.throwIfAborted();
  }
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
