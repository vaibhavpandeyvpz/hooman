import { REASONING_BUDGET_TOKENS, type ReasoningEffort } from "./types.js";

/** Both the Messages API and Bedrock accept Claude's native thinking fields. */
export function claudeThinking(model: string, effort?: ReasoningEffort) {
  if (!effort) return { thinking: { type: "disabled" } };
  if (/claude[-.](opus|sonnet|haiku)[-.](4[-.][6-9]|[5-9])/i.test(model)) {
    return {
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: effort === "minimal" ? "low" : effort },
    };
  }
  return {
    thinking: {
      type: "enabled",
      budget_tokens: REASONING_BUDGET_TOKENS[effort],
    },
  };
}

// Only send the optional "none" value to deployments known to accept it.
// Other models can use their own default, including required reasoning.
export function supportsNoEffort(model: string): boolean {
  return /\bgpt-5\.\d+\b(?!-pro\b)/i.test(model);
}
