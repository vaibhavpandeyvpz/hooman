import { question } from "./routes.js";
import { resolveCredentials } from "../secrets/config.js";
import type { GoogleProviderOptions } from "../models/types.js";

export async function google(options: GoogleProviderOptions) {
  const {
    auth,
    project,
    location = "global",
    apiKey,
  } = await resolveCredentials(options);
  let url = "https://generativelanguage.googleapis.com/v1beta/decisions";
  let credentials: () => Promise<Record<string, string>>;
  if (auth === "adc") {
    if (
      !project ||
      !/^[a-z0-9-]+$/.test(project) ||
      !["global", "us", "eu"].includes(location)
    )
      throw Error("Invalid Google project or location");
    const host =
      location === "global"
        ? "aiplatform.googleapis.com"
        : "aiplatform." + location + ".rep.googleapis.com";
    url =
      "https://" +
      host +
      "/v1beta1/projects/" +
      project +
      "/locations/" +
      location +
      "/decisions";
    const { GoogleAuth } = await import("google-auth-library");
    const client = new GoogleAuth({
      projectId: project,
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    });
    credentials = async () =>
      Object.fromEntries((await client.getRequestHeaders(url)).entries());
  } else {
    if (!apiKey) throw Error("Missing Google key");
    credentials = async () => ({ "x-goog-api-key": apiKey });
  }
  return async (
    model: string,
    { text, choices, instructions }: ReturnType<typeof question>,
    signal: AbortSignal,
  ) => {
    const headers = await credentials();
    signal.throwIfAborted();
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal,
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        input: [{ type: "text", text }],
        questions: {
          route: { type: "choice", instructions, criteria: choices },
        },
      }),
    });
    if (!res.ok) throw Error("Decisions HTTP " + res.status);
    const data = await res.json();
    if (
      !data.promptFeedback?.blockReason &&
      !data.prompt_feedback?.block_reason
    )
      return data.answers?.route;
  };
}
