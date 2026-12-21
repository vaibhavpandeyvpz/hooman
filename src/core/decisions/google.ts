import type { question } from "./routes.js";
import { resolveCredentials } from "../secrets/config.js";
import type { GoogleProviderOptions } from "../models/types.js";

export async function google(options: GoogleProviderOptions) {
  const {
    auth,
    project,
    location = "global",
    apiKey,
  } = await resolveCredentials(options);
  const { GoogleGenAI } = await import("google-genai-voice");
  const adc = auth === "adc";
  if (
    adc &&
    (!project ||
      !/^[a-z0-9-]+$/.test(project) ||
      !["global", "eu", "us"].includes(location))
  )
    throw Error("Invalid Google project or location");
  if (!adc && !apiKey) throw Error("Missing Google key");
  const host =
    location === "global"
      ? "aiplatform.googleapis.com"
      : "aiplatform." + location + ".rep.googleapis.com";
  const client = new GoogleGenAI(
    adc
      ? {
          vertexai: true,
          project,
          location,
          httpOptions: { baseUrl: "https://" + host, apiVersion: "v1beta1" },
        }
      : {
          vertexai: false,
          apiKey,
          httpOptions: {
            baseUrl: "https://generativelanguage.googleapis.com",
            apiVersion: "v1beta",
          },
        },
  );
  return async (
    model: string,
    { text, choices, instructions }: ReturnType<typeof question>,
    signal: AbortSignal,
  ) => {
    const data = await client.decisions.create(
      {
        model,
        input: [{ type: "text", text }],
        questions: {
          route: { type: "choice", instructions, criteria: choices },
        },
      },
      {
        fetch_options: { signal, redirect: "error" },
        retries: { strategy: "none" },
      },
    );
    if (!data.prompt_feedback?.block_reason) return data.answers?.route;
  };
}
