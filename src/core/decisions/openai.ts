import type { question } from "./routes.js";
import { voiceClient } from "../voice/openai.js";
import type { OpenAIProviderOptions } from "../models/types.js";

export async function openai(options: OpenAIProviderOptions) {
  const client = await voiceClient(options);
  return async (
    model: string,
    { text, instructions, choices }: ReturnType<typeof question>,
    signal: AbortSignal,
  ) => {
    const data = await client.decisions.create(
      {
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
      },
      { signal },
    );
    const answer = data.answers?.[0];
    if (
      data.answers?.length === 1 &&
      answer?.name === "route" &&
      answer.type === "choice"
    )
      return answer;
  };
}
