import { selectTransport } from "../transport.js";
import { geminiLive } from "../realtime/gemini.js";
import type { GoogleProviderOptions } from "../../models/types.js";
import { googleClient } from "../../models/google-client.js";
import { resolveCredentials } from "../../secrets/config.js";
import type { Settings, Synthesize } from "../types.js";

export async function gemini(
  settings: Settings,
  options: GoogleProviderOptions,
): Promise<Synthesize> {
  const client = googleClient(await resolveCredentials(options));
  const speech: Synthesize = async function* (text, signal) {
    const request = {
      model: settings.model,
      contents: settings.instructions
        ? settings.instructions + "\n\n" + text
        : text,
      config: {
        abortSignal: signal,
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.voice } },
        },
      },
    };
    const responses = settings.streaming
      ? await client.models.generateContentStream(request)
      : [await client.models.generateContent(request)];
    for await (const response of responses) {
      for (const { inlineData } of response.candidates?.[0]?.content?.parts ??
        []) {
        if (inlineData?.data && inlineData.mimeType?.startsWith("audio/"))
          yield Buffer.from(inlineData.data, "base64");
      }
    }
  };
  return selectTransport(
    settings.transport,
    speech,
    geminiLive(settings, client),
  );
}
