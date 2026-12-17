import {
  BedrockRuntimeClient,
  InvokeModelWithBidirectionalStreamCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-provider-ini";
import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import type {
  Options,
  TranscriptionContext,
  TranscriptionProvider,
} from "./types.js";

function clientFor({
  region,
  accessKeyId,
  secretAccessKey,
  sessionToken,
  profile,
}: Options) {
  const config = {
    region: region || "us-east-1",
    maxAttempts: 1,
    ignoreConfiguredEndpointUrls: true,
  };
  // The SDK signs the bidirectional event frames with AWS credentials.
  const credentials =
    accessKeyId && secretAccessKey
      ? { accessKeyId, secretAccessKey, sessionToken }
      : profile
        ? fromIni({ profile })
        : undefined;
  if (!credentials)
    throw Error(
      "Nova Sonic needs an AWS profile or AWS access key credentials for event signing.",
    );
  return new BedrockRuntimeClient({
    ...config,
    credentials,
    authSchemePreference: ["sigv4"],
  });
}

const pcm = {
  mediaType: "audio/lpcm",
  sampleSizeBits: 16,
  channelCount: 1,
  encoding: "base64",
  audioType: "SPEECH",
};
const silence = Buffer.alloc(1280).toString("base64");

// Bound a Sonic conversation to one local utterance. Start streaming on speech
// onset and close at the first assistant transition. No assistant output is
// played, dispatched as a tool, or included in subsequent conversations.
function utterance(
  client: BedrockRuntimeClient,
  modelId: string,
  { emit, fail, signal }: TranscriptionContext,
) {
  const promptName = randomUUID(),
    contentName = randomUUID();
  const body = new PassThrough({ objectMode: true });
  const abort = new AbortController();
  const result = Promise.withResolvers<string>();
  let closed = false,
    user = false,
    text = "",
    complete = false;
  let padding: NodeJS.Timeout | undefined;
  function send(event: object) {
    body.write({ chunk: { bytes: Buffer.from(JSON.stringify({ event })) } });
  }
  send({
    sessionStart: {
      inferenceConfiguration: { maxTokens: 64, topP: 0.9, temperature: 0.1 },
      turnDetectionConfiguration: { endpointingSensitivity: "HIGH" },
    },
  });
  send({
    promptStart: {
      promptName,
      textOutputConfiguration: { mediaType: "text/plain" },
      audioOutputConfiguration: {
        ...pcm,
        sampleRateHertz: 24000,
        voiceId: "tiffany",
      },
    },
  });
  send({
    contentStart: {
      promptName,
      contentName,
      type: "AUDIO",
      interactive: true,
      role: "USER",
      audioInputConfiguration: { ...pcm, sampleRateHertz: 16000 },
    },
  });
  function audio(content: string) {
    send({ audioInput: { promptName, contentName, content } });
  }
  function end() {
    if (closed) return;
    closed = true;
    clearInterval(padding);
    send({ contentEnd: { promptName, contentName } });
    send({ promptEnd: { promptName } });
    send({ sessionEnd: {} });
    body.end();
    result.resolve(text.trim());
  }
  async function receive() {
    const response = await client.send(
      new InvokeModelWithBidirectionalStreamCommand({ modelId, body }),
      { abortSignal: abort.signal },
    );
    if (!response.body) throw Error();
    for await (const packet of response.body) {
      if (closed) break;
      if (!packet.chunk?.bytes) throw Error();
      const { event } = JSON.parse(
        Buffer.from(packet.chunk.bytes).toString("utf8"),
      );
      const start = event.contentStart;
      if (start) {
        user =
          start.role === "USER" &&
          start.type === "TEXT" &&
          JSON.parse(start.additionalModelFields || "{}").generationStage !==
            "SPECULATIVE";
        if (start.role === "ASSISTANT") {
          complete = true;
          if (padding) end();
        }
      }
      const delta = event.textOutput;
      if (user) complete = false;
      if (user && delta?.content && (!delta.role || delta.role === "USER")) {
        text +=
          text && !/\s$/u.test(text) && !/^\s/u.test(delta.content)
            ? " " + delta.content
            : delta.content;
        emit("partial", text);
      }
      if (event.contentEnd) user = false;
    }
    if (!closed) throw Error();
  }
  void receive().catch(() => {
    if (closed || signal.aborted) return;
    const error = Error(
      "Nova Sonic stream failed. Check Bedrock credentials, region and model access.",
    );
    fail(error);
    end();
  });
  return {
    send(frame: Int16Array) {
      audio(
        Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength).toString(
          "base64",
        ),
      );
    },
    commit() {
      // Sonic detects turn boundaries from audio. Feed silence, never new mic
      // samples, while it finalizes the last USER segment.
      if (complete) end();
      else padding = setInterval(() => audio(silence), 40);
      return result.promise;
    },
    stop() {
      end();
      abort.abort();
    },
  };
}

export const create: TranscriptionProvider["create"] = async (
  options,
  context,
) => {
  const client = clientFor(options);
  let current: ReturnType<typeof utterance> | undefined;
  return {
    send(frame) {
      current ??= utterance(client, options.model!, context);
      current.send(frame);
    },
    async commit() {
      if (!current) return "";
      const turn = current;
      try {
        return await turn.commit();
      } finally {
        turn.stop();
        current = undefined;
      }
    },
    stop() {
      current?.stop();
      client.destroy();
    },
  };
};
