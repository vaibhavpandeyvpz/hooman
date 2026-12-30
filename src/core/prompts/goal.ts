export const GOAL_COMMAND = {
  name: "goal",
  description: "Work toward a goal and retry with feedback from an LLM judge.",
} as const;
export const GOAL_USAGE = "Usage: /goal <desired outcome>";
export const GOAL_FEEDBACK = "Goal judge feedback:\n";
const prefix = "Work toward the following goal:\n";

/** Undefined for a normal turn, empty for a command missing its goal. */
export function parseGoal(text: string): string | undefined {
  const trimmed = text.trim();
  return /^\/goal(?:\s|$)/i.test(trimmed) ? trimmed.slice(5).trim() : undefined;
}

export function goalPrompt(goal: string) {
  return prefix + goal;
}

export function displayGoal(text: string) {
  return text.startsWith(prefix)
    ? "/goal " + text.slice(prefix.length)
    : undefined;
}

export function cliGoalPrompt(prompt: string | undefined, goal?: string) {
  if (goal === undefined) return prompt;
  const task = prompt?.trim();
  return "/goal " + (task ? task + "\n\nGoal: " : "") + goal;
}
