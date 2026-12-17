import { question } from "./routes.js";
import { resolveCredentials } from "../secrets/config.js";
import type { OpenAIProviderOptions } from "../models/types.js";

// LiteLLM exposes the OpenAI Decisions wire format under the gateway's deployment alias.
export async function openai(options: OpenAIProviderOptions) {
  const { apiKey, headers, baseURL } = await resolveCredentials(options);
  const base = (baseURL || "https://api.openai.com").replace(/\/(v1\/?)?$/, "");
  if (!apiKey && !baseURL) throw Error("Missing OpenAI key");
  return async (
    model: string,
    { text, choices, instructions }: ReturnType<typeof question>,
    signal: AbortSignal,
  ) => {
    const res = await fetch(base + "/v1/decisions", {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        ...headers,
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: "Bearer " + apiKey } : {}),
      },
      body: JSON.stringify({
        model,
        input: [{ role: "user", content: [{ type: "input_text", text }] }],
        questions: [
          {
            name: "route",
            type: "choice",
            instructions:
              instructions +
              "\n" +
              Object.entries(choices)
                .map(([key, label]) => key + " = " + label)
                .join("\n"),
            choices: Object.keys(choices).map((value) => ({ value })),
          },
        ],
      }),
    });
    if (!res.ok) throw Error("Decisions HTTP " + res.status);
    const data = await res.json();
    const answer = data.answers?.[0];
    if (
      data.answers?.length === 1 &&
      answer?.name === "route" &&
      answer.type === "choice"
    )
      return answer;
  };
}
