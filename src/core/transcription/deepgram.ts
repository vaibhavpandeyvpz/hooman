import { DeepgramClient } from "@deepgram/sdk";
import { requireKey } from "./credentials.js";
import type { TranscriptionProvider } from "./types.js";

export const create: TranscriptionProvider["create"] = async (
  options,
  { emit, signal, fail },
) => {
  const client = new DeepgramClient({ apiKey: requireKey(options) });
  const stream = await client.listen.v1.connect({
    model: options.model!,
    language: options.language,
    encoding: "linear16",
    sample_rate: 16000,
    interim_results: "true",
    punctuate: "true",
    endpointing: false,
    reconnectAttempts: 0,
    connectionTimeoutInSeconds: 10,
    abortSignal: signal,
  });
  let closed = false,
    confirmed = "",
    sent = 0,
    processed = 0;
  let pending: ReturnType<typeof Promise.withResolvers<string>> | undefined;
  let idle: NodeJS.Timeout | undefined;
  const error = () =>
    Error(
      "Deepgram transcription failed. Check the API key, model and language.",
    );
  function stop() {
    if (closed) return;
    closed = true;
    clearInterval(idle);
    idle = undefined;
    pending?.reject(signal.reason ?? error());
    stream.close();
  }
  function disconnected() {
    if (closed || signal.aborted) return;
    stop();
    fail(error());
  }
  function finish() {
    pending?.resolve(confirmed);
    pending = undefined;
    confirmed = "";
  }
  stream.on("close", disconnected);
  stream.on("error", disconnected);
  stream.on("message", (message) => {
    if (closed) return;
    if (message.type === "Error") return disconnected();
    if (message.type !== "Results") return;
    const part = message.channel.alternatives[0]?.transcript ?? "";
    const text = [confirmed, part].filter(Boolean).join(" ");
    if (text) emit("partial", text);
    if (message.is_final) {
      confirmed = text;
      processed = Math.round((message.start + message.duration) * 16000);
      // A flush of an already-final segment may have no from_finalize reply.
      if (pending && (message.from_finalize || processed >= sent)) finish();
    }
  });
  signal.throwIfAborted();
  signal.addEventListener("abort", stop, { once: true });
  stream.connect();
  try {
    await stream.waitForOpen();
  } catch {
    stop();
    throw error();
  }
  signal.throwIfAborted();
  idle = setInterval(() => {
    try {
      stream.sendKeepAlive({ type: "KeepAlive" });
    } catch {
      disconnected();
    }
  }, 3500).unref();
  return {
    send(samples) {
      sent += samples.length;
      stream.sendMedia(samples);
    },
    commit() {
      if (processed >= sent) {
        const result = confirmed;
        confirmed = "";
        return Promise.resolve(result);
      }
      pending = Promise.withResolvers<string>();
      const { promise } = pending;
      stream.sendFinalize({ type: "Finalize" });
      return promise;
    },
    stop,
  };
};
