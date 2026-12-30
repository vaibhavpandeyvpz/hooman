import {
  AfterInvocationEvent,
  type Agent,
  type LocalAgent,
  type Model,
} from "@strands-agents/sdk";
import {
  GoalLoop,
  type GoalResult,
} from "@strands-agents/sdk/vended-plugins/goal";
import { runWithAgentMemoryScope } from "../memory/runtime.js";
import { releaseModelContext } from "../models/index.js";
import { GOAL_FEEDBACK } from "../prompts/goal.js";

const maxAttempts = 5;
const judges = new WeakMap<Agent, () => Promise<Model>>();
const retrying = new WeakSet<LocalAgent>();

export function registerGoalJudge(
  agent: Agent,
  createJudge: () => Promise<Model>,
) {
  judges.set(agent, createJudge);
}

export function isGoalRetry(agent: LocalAgent) {
  return retrying.has(agent);
}

type Report = (message: string) => void | Promise<void>;

/** Keep a goal and its SDK hooks local to one serialized turn. */
export async function runAgentTurn(
  agent: Agent,
  goal: string | undefined,
  report: Report,
  run: () => Promise<unknown>,
): Promise<GoalResult | undefined> {
  if (!goal) {
    await runWithAgentMemoryScope(agent, run);
    return;
  }
  const judge = await judges.get(agent)?.();
  const cleanup: Array<() => void> = [];
  let attempt = 1;
  let cancelled = false;
  try {
    const loop = new GoalLoop({
      goal,
      judge: { model: judge ?? agent.model },
      maxAttempts,
      timeout: 600_000,
      resumePromptTemplate: (feedback) =>
        GOAL_FEEDBACK +
        (feedback || "The goal is still unmet.") +
        "\nContinue working toward the original goal. Respect existing approvals and avoid repeating completed actions.",
    });

    // GoalLoop binds one immutable goal per host. Give it a turn-local view
    // of the live agent, forwarding hook registration and retaining disposers.
    const scope: LocalAgent = Object.create(agent);
    scope.addHook = (type, handler, options) => {
      const remove = agent.addHook(
        type,
        async (event) => {
          if (!(event instanceof AfterInvocationEvent)) return handler(event);
          if (!agent.cancelSignal.aborted) await handler(event);
          if (!agent.cancelSignal.aborted && event.resume !== undefined) {
            retrying.add(agent);
            await report(`Goal unmet. Retrying (${++attempt}/${maxAttempts}).`);
          }
          if (agent.cancelSignal.aborted) {
            cancelled = true;
            event.resume = undefined;
          }
        },
        options,
      );
      cleanup.push(remove);
      return remove;
    };
    loop.initAgent(scope);
    await runWithAgentMemoryScope(agent, run);
    if (cancelled) return;
    const result = loop.lastResult(scope);
    if (!result) throw new Error("Goal evaluation did not finish.");
    const count = result.attempts.length;
    const feedback = result.attempts.at(-1)?.feedback;
    const reason =
      result.stopReason === "maxAttempts"
        ? `${count} attempts`
        : result.stopReason === "timeout"
          ? "time limit reached"
          : "request limit reached";
    await report(
      result.passed
        ? `Goal met after ${count} attempt${count === 1 ? "" : "s"}.`
        : `Goal unmet (${reason}).${feedback ? " " + feedback : ""}`,
    );
    return result;
  } finally {
    for (const remove of cleanup) remove();
    retrying.delete(agent);
    if (judge && judge !== agent.model) await releaseModelContext(judge);
  }
}
