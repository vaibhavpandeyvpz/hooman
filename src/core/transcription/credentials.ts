import type { ResolvedTranscription } from "./settings.js";
import type { Config } from "../config.js";
import { resolveTranscription, type Transcription } from "./config.js";

// Only the private audio process receives the selected provider's credentials.
// Never persist them in the model or include them in a client event.
export function runtimeModel(
  model: Transcription,
  { providers }: Pick<Config, "providers">,
) {
  const resolved: ResolvedTranscription = resolveTranscription(
    model,
    providers,
  );
  if (
    resolved.kind === "audio-cpp" ||
    resolved.kind === "google-cloud" ||
    resolved.options.apiKey
  )
    return resolved;
  const saved = providers.find((p) => p.name === model.provider);
  if (saved?.provider === "deepgram") {
    resolved.options.apiKey = saved.options.apiKey;
    return resolved;
  }
  if (saved?.provider === "bedrock") {
    const { region, profile, accessKeyId, secretAccessKey, sessionToken } =
      saved.options;
    if (!profile?.trim() && !(accessKeyId && secretAccessKey))
      throw Error(
        "Set an AWS profile or access key pair on the Bedrock provider to sign Nova Sonic events.",
      );
    for (const [key, value] of Object.entries({
      region,
      profile,
      accessKeyId,
      secretAccessKey,
      sessionToken,
    }))
      if (value) resolved.options[key] = value;
    return resolved;
  }
  if (!saved || (saved.provider !== "google" && saved.provider !== "openai"))
    throw Error("Choose a saved transcription provider.");
  if (saved.provider === "google" && saved.options.auth === "adc") {
    const { project, location = "global" } = saved.options;
    if (!project)
      throw Error("Set the Vertex AI project on your Google provider.");
    return {
      ...resolved,
      options: { ...resolved.options, auth: "adc", project, location },
    };
  }
  const { apiKey } = saved.options;
  if (apiKey) resolved.options.apiKey = apiKey;
  else if (saved.provider !== "openai" || !saved.options.baseURL)
    throw Error("Set the API key on the saved transcription provider.");
  if (saved.provider === "openai") {
    if (saved.options.baseURL) resolved.options.baseURL = saved.options.baseURL;
    if (saved.options.headers) resolved.headers = saved.options.headers;
  }
  return resolved;
}

export function requireKey(options: Record<string, string>) {
  if (!options.apiKey)
    throw Error("Set the API key on the saved transcription provider.");
  return options.apiKey;
}
