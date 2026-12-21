import { Modality } from "@google/genai";
import { googleClient } from "../models/google-client.js";
import type { TranscriptionProvider } from "./types.js";

// Hooman owns endpointing. Disable server VAD so each local speech boundary
// corresponds to one activityEnd on the persistent Gemini Live connection.
export const create: TranscriptionProvider["create"] = async (
  options,
  { signal, emit, fail },
) => {
  const client = googleClient({
    auth: options.auth === "adc" ? "adc" : "apiKey",
    project: options.project,
    location: options.location,
    apiKey: options.apiKey,
  });
  let failed = false,
    active = false,
    closed = false,
    text = "";
  let pending: ReturnType<typeof Promise.withResolvers<string>> | undefined;
  const opening = Promise.withResolvers<never>();
  let connected = false;
  function disconnected(reason = "") {
    if (failed || closed || signal.aborted) return;
    failed = true;
    const error = Error(
      /prepayment credits are depleted/i.test(reason)
        ? "Gemini Developer API credits are depleted. Check billing in Google AI Studio."
        : "Gemini Live disconnected. Check Google credentials, model access and quota.",
    );
    if (!connected) return opening.reject(error);
    pending?.reject(error);
    fail(error);
  }
  // The SDK can close the socket before setupComplete without rejecting connect().
  const abort = () => opening.reject(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => disconnected(), 15000);
  const connection = client.live
    .connect({
      model: options.model!,
      config: {
        abortSignal: signal,
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {
          languageCodes: options.language ? [options.language] : [],
        },
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      },
      callbacks: {
        onerror: () => disconnected(),
        onclose: (event) => disconnected(event.reason),
        onmessage({ serverContent: content }) {
          if (!active || closed || !content) return;
          if (content.inputTranscription?.text)
            text += content.inputTranscription.text;
          const interim = content.interimInputTranscription?.text;
          if (interim || content.inputTranscription?.text)
            emit("partial", text + (interim ?? ""));
          if (
            pending &&
            (content.turnComplete ||
              content.generationComplete ||
              content.inputTranscription?.finished)
          ) {
            pending.resolve(text.trim());
            pending = undefined;
            active = false;
            text = "";
          }
        },
      },
    })
    .catch(() => {
      signal.throwIfAborted();
      throw Error(
        "Could not connect to Gemini Live. Check the API key and transcription model.",
      );
    });
  const session = await Promise.race([connection, opening.promise]).finally(
    () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      if (failed || signal.aborted)
        void connection.then(
          (live) => live.close(),
          () => {},
        );
    },
  );
  connected = true;
  function stop() {
    if (closed) return;
    closed = true;
    pending?.reject(signal.reason ?? Error("Gemini Live closed."));
    session.close();
  }
  if (signal.aborted) {
    stop();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", stop, { once: true });
  return {
    send(frame) {
      if (!active) {
        active = true;
        session.sendRealtimeInput({ activityStart: {} });
      }
      const data = Buffer.from(
        frame.buffer,
        frame.byteOffset,
        frame.byteLength,
      ).toString("base64");
      session.sendRealtimeInput({
        audio: { data, mimeType: "audio/pcm;rate=16000" },
      });
    },
    commit() {
      pending = Promise.withResolvers<string>();
      const { promise } = pending;
      session.sendRealtimeInput({ activityEnd: {} });
      return promise;
    },
    stop,
  };
};
