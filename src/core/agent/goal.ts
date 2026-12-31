import {
  AfterInvocationEvent,
  BeforeInvocationEvent,
  HookRegistry,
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
import { GOAL_FEEDBACK, type GoalStatus } from "../prompts/goal.js";
import type { ChatTurnSteeringController } from "./turn-steering.js";
import { hooksFor } from "./command-hooks.js";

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

type LiveTurn = {
  steering: ChatTurnSteeringController;
  status: (state: GoalStatus) => void;
};

function createEvaluation(agent: Agent, goal: string, getJudge: () => Model) {
  // A new registry isolates each immutable GoalLoop without restarting the
  // worker or attaching additional listeners to the running agent.
  const hooks = new HookRegistry();
  // Resolve the configured model only when the natural-language judge runs.
  const scope: LocalAgent = Object.create(agent, {
    auxModel: { get: getJudge },
  });
  scope.addHook = hooks.addCallback.bind(hooks);
  const loop = new GoalLoop({
    goal,
    maxAttempts,
    timeout: 600_000,
    resumePromptTemplate: (feedback) =>
      GOAL_FEEDBACK +
      (feedback || "The goal is still unmet.") +
      "\nContinue working toward the current goal. Respect existing approvals and avoid repeating completed actions.",
  });
  loop.initAgent(scope);
  return { hooks, result: () => loop.lastResult(scope) };
}

type Target = {
  goal: string;
  attempt: number;
  evaluation: ReturnType<typeof createEvaluation>;
  ready?: Promise<BeforeInvocationEvent>;
};

/** A single worker invocation can acquire or replace its goal while running. */
export async function runAgentTurn(
  agent: Agent,
  goal: string | undefined,
  report: Report,
  run: () => Promise<unknown>,
  live?: LiveTurn,
): Promise<GoalResult | undefined> {
  if (!goal && !live) {
    await runWithAgentMemoryScope(agent, run);
    return;
  }
  let judge: Model | undefined;
  let target: Target | undefined;
  let cancelled = false;
  let before: BeforeInvocationEvent | undefined;
  const show = (active: Target, phase: GoalStatus["phase"]) =>
    live?.status({
      goal: active.goal,
      attempt: active.attempt,
      maxAttempts,
      phase,
    });
  function activate(text: string) {
    const replaced = !!target;
    const evaluation = createEvaluation(
      agent,
      text,
      () => judge ?? agent.model,
    );
    // A goal added mid-pass missed the worker's BeforeInvocation event.
    target = {
      goal: text,
      attempt: 1,
      evaluation,
      ready: before && evaluation.hooks.invokeCallbacks(before),
    };
    show(target, replaced ? "replaced" : "working");
  }

  const removeBefore = agent.addHook(BeforeInvocationEvent, (event) => {
    before = event;
    if (target) target.ready = target.evaluation.hooks.invokeCallbacks(event);
  });
  const removeAfter = agent.addHook(AfterInvocationEvent, async (event) => {
    if (agent.cancelSignal.aborted) {
      cancelled = true;
      return;
    }
    const current = target;
    before = undefined;
    if (current && !live?.steering.hasPending) {
      await current.ready;
      show(current, "evaluating");
      judge ??= (await judges.get(agent)?.()) ?? agent.model;
      if (
        !agent.cancelSignal.aborted &&
        target === current &&
        !live?.steering.hasPending
      ) {
        await current.evaluation.hooks.invokeCallbacks(event);
      }
    }
    if (agent.cancelSignal.aborted) {
      cancelled = true;
      event.resume = undefined;
    } else if (target !== current || live?.steering.hasPending) {
      // Guidance arrived after the last model call, possibly while judging.
      // Discard the stale verdict. The steering intervention supplies the
      // input at the next model boundary under the same invocation lock.
      if (current && current === target) {
        if (event.resume !== undefined) current.attempt++;
        show(current, "working");
      }
      event.resume = [];
      retrying.add(agent);
    } else if (current && event.resume !== undefined) {
      retrying.add(agent);
      current.attempt++;
      show(current, "refining");
      await report(`Goal unmet. Retrying (${current.attempt}/${maxAttempts}).`);
      if (target !== current) event.resume = [];
      if (agent.cancelSignal.aborted) {
        cancelled = true;
        event.resume = undefined;
      }
    }
  });
  try {
    if (goal) activate(goal);
    live?.steering.bindGoals(
      activate,
      !!hooksFor(agent)?.has("UserPromptSubmit"),
    );
    await runWithAgentMemoryScope(agent, run);
    if (cancelled || !target) return;
    const result = target.evaluation.result();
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
    live?.steering.endTurn();
    removeBefore();
    removeAfter();
    retrying.delete(agent);
    if (judge && judge !== agent.model) await releaseModelContext(judge);
  }
}
