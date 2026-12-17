import type { GoogleProviderOptions } from "../models/types.js";
import { googleClient } from "../models/google-client.js";
import { resolveCredentials } from "../secrets/config.js";
import type { Settings, Synthesize } from "./types.js";

export async function gemini(
  t: Settings,
  options: GoogleProviderOptions,
): Promise<Synthesize> {
  const client = googleClient(await resolveCredentials(options));
  return async function* (text, signal) {
    const request = {
      model: t.model,
      contents: t.instructions ? t.instructions + "\n\n" + text : text,
      config: {
        abortSignal: signal,
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: t.voice } },
        },
      },
    };
    const responses = t.streaming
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
}
