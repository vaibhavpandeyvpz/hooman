import type { Control } from "../vision/controls.js";
import type { Config } from "../config.js";
import { decisionProvider, type DecisionSettings } from "./settings.js";
import {
  question,
  type Decision,
  routes,
  type Route,
  type Decide,
} from "./routes.js";

async function connect(
  settings: DecisionSettings,
  providers: Config["providers"],
) {
  const p = decisionProvider(settings, providers);
  if (p.provider === "google")
    return (await import("./google.js")).google(p.options);
  if (p.provider === "typesafe")
    return (await import("./typesafe.js")).typesafe(p.options);
  if (p.provider === "openai")
    return (await import("./openai.js")).openai(p.options);
  throw Error("Unsupported decision provider");
}
export function parseAnswer(
  answer: unknown,
  minimum = 0.65,
  controls: readonly Control[] = [],
): Decision {
  if (
    !answer ||
    typeof answer !== "object" ||
    !("choice" in answer) ||
    typeof answer.choice !== "string" ||
    !("confidence" in answer) ||
    typeof answer.confidence !== "number" ||
    !(answer.confidence >= 0 && answer.confidence <= 1)
  )
    throw Error("Invalid decision answer");
  if (Object.hasOwn(routes, answer.choice))
    return answer.confidence >= minimum ? (answer.choice as Route) : "agent";
  const control = controls.find((_, i) => answer.choice === "c" + i);
  if (!control) throw Error("Invalid control choice");
  return answer.confidence >= Math.max(minimum, 0.85) ? { control } : "agent";
}

export function createDecider(
  settings: DecisionSettings,
  providers: Config["providers"],
): Decide {
  // Gemini and Luna report different confidence for the same short requests.
  const minimum =
    decisionProvider(settings, providers).provider === "google" ? 0.9 : 0.65;
  // Resolve vault references once per voice session. Do not retry a failed turn.
  let ready: ReturnType<typeof connect> | undefined;
  return async (text, signal, controls = []) => {
    ready ??= connect(settings, providers).catch((e) => {
      ready = undefined;
      throw e;
    });
    const run = await ready;
    signal.throwIfAborted();
    return parseAnswer(
      await run(settings.model, question(text, controls), signal).catch(
        (e: unknown) => {
          signal.throwIfAborted();
          const status =
            e instanceof Error && "status" in e ? e.status : undefined;
          throw Error(
            typeof status === "number"
              ? "Decisions HTTP " + status
              : "Decision request failed",
          );
        },
      ),
      minimum,
      controls,
    );
  };
}
