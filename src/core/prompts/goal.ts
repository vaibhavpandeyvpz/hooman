export type GoalStatus = {
  goal: string;
  attempt: number;
  maxAttempts: number;
  phase: "working" | "replaced" | "evaluating" | "refining";
};

export const GOAL_COMMAND = {
  name: "goal",
  description: "Work toward a goal and retry with feedback from an LLM judge.",
} as const;
export const GOAL_USAGE = "Usage: /goal <desired outcome>";
export const GOAL_FEEDBACK = "Goal judge feedback:\n";
const prefix = "Work toward the following goal:\n";
const replacement =
  "Use this as the current goal, replacing any previous goal. Continue from the work already done:\n";

export function steerGoalPrompt(goal: string) {
  return replacement + goal;
}

/** Undefined for a normal turn, empty for a command missing its goal. */
export function parseGoal(text: string): string | undefined {
  const trimmed = text.trim();
  return /^\/goal(?:\s|$)/i.test(trimmed) ? trimmed.slice(5).trim() : undefined;
}

export function goalPrompt(goal: string) {
  return prefix + goal;
}

export function displayGoal(text: string) {
  if (text.startsWith(replacement))
    return "/goal " + text.slice(replacement.length);
  return text.startsWith(prefix)
    ? "/goal " + text.slice(prefix.length)
    : undefined;
}

export function cliGoalPrompt(prompt: string | undefined, goal?: string) {
  if (goal === undefined) return prompt;
  const task = prompt?.trim();
  return "/goal " + (task ? task + "\n\nGoal: " : "") + goal;
}
