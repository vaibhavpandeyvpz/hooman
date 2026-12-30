import { resolveCredential } from "../secrets/config.js";
import type { question } from "./routes.js";

export async function typesafe(options: { apiKey: string }) {
  const key = await resolveCredential(options.apiKey);
  return async (
    model: string,
    { text, instructions, choices }: ReturnType<typeof question>,
    signal: AbortSignal,
  ) => {
    const response = await fetch("https://api.typesafe.ai/v1/systemone", {
      method: "POST",
      signal,
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({
        model,
        state: text,
        questions: {
          route: { type: "choice", instructions, criteria: choices },
        },
      }),
    });
    if (!response.ok)
      throw Object.assign(new Error("Decision request failed"), {
        status: response.status,
      });
    const result = (await response.json()) as {
      answers?: { route?: { type?: string } };
    };
    const answer = result.answers?.route;
    if (answer?.type === "choice") return answer;
  };
}
