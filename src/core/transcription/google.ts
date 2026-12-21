import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { TranscriptionProvider } from "./types.js";

export const create: TranscriptionProvider["create"] = async (
  options,
  { emit, signal, fail },
) => {
  const { v2 } = await import("@google-cloud/speech");
  async function authentication() {
    const { GoogleAuth, JWT } = await import("google-auth-library");
    if (!options.credentialsFile)
      return new GoogleAuth({
        projectId: options.project,
        scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      });
    if (!isAbsolute(options.credentialsFile))
      throw Error("Choose an absolute path to a Google service account file.");

    const account = await readFile(options.credentialsFile, "utf8")
      .then((data) => JSON.parse(data))
      .catch(() => undefined);
    if (
      account?.type !== "service_account" ||
      typeof account.client_email !== "string" ||
      !account.client_email ||
      typeof account.private_key !== "string" ||
      !account.private_key
    )
      throw Error("Check the Google service account file.");
    return new GoogleAuth({
      projectId: options.project,
      authClient: new JWT({
        email: account.client_email,
        key: account.private_key,
        scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      }),
    });
  }
  const auth = await authentication();
  const client = new v2.SpeechClient({
    projectId: options.project,
    auth,
    apiEndpoint:
      options.location === "global"
        ? "speech.googleapis.com"
        : options.location + "-speech.googleapis.com",
  });
  try {
    await client.initialize();
    signal.throwIfAborted();
  } catch {
    await client.close();
    throw Error(
      "Google Speech could not initialize. Check ADC or the configured service account file.",
    );
  }
  let stream: ReturnType<typeof client._streamingRecognize> | undefined;
  const frames: Buffer[] = [];
  function flush() {
    if (frames.length)
      stream?.write({ audio: Buffer.concat(frames.splice(0)) });
  }
  let final = "",
    done: ReturnType<typeof Promise.withResolvers<string>> | undefined;
  return {
    send(frame) {
      if (!stream) {
        stream = client._streamingRecognize();
        stream.on("error", () =>
          fail(
            Error(
              "Google speech failed. Check credentials, project, location and model.",
            ),
          ),
        );
        stream.on("data", (msg) => {
          let draft = "";
          for (const result of msg.results ?? []) {
            const text = result.alternatives?.[0]?.transcript ?? "";
            if (result.isFinal) final += text + " ";
            else draft += text;
          }
          emit("partial", (final + draft).trim());
        });
        stream.on("end", () => {
          if (!done)
            return fail(Error("Google ended the speech stream early."));
          const { resolve } = done;
          done = undefined;
          stream = undefined;
          resolve(final.trim());
          final = "";
        });
        stream.write({
          recognizer:
            "projects/" +
            options.project +
            "/locations/" +
            options.location +
            "/recognizers/_",
          streamingConfig: {
            config: {
              explicitDecodingConfig: {
                encoding: "LINEAR16",
                sampleRateHertz: 16000,
                audioChannelCount: 1,
              },
              languageCodes: [options.language],
              model: options.model,
            },
            streamingFeatures: { interimResults: true },
          },
        });
      }
      frames.push(
        Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength),
      );
      if (frames.length >= 5) flush();
    },
    commit() {
      done = Promise.withResolvers<string>();
      const { promise } = done;
      flush();
      stream?.end();
      return promise;
    },
    stop() {
      done?.reject(signal.reason ?? Error("Transcription closed."));
      stream?.destroy();
      void client.close();
    },
  };
};
