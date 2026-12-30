import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Agent,
  Model,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import {
  registerGoalJudge,
  runAgentTurn,
  isGoalRetry,
} from "../src/core/agent/goal.js";
import {
  cliGoalPrompt,
  parseGoal,
  goalPrompt,
} from "../src/core/prompts/goal.js";
import { commandText } from "../src/core/prompts/commands.js";
import { transcriptMessages } from "../src/core/sessions/transcript.js";
import {
  ACP_RESERVED_COMMAND_NAMES,
  acpSlashCommands,
} from "../src/acp/commands.js";
import { NamedLlmConfigSchema } from "../src/core/models/types.js";
import {
  saveConfigLlm,
  setDefaultConfigLlm,
} from "../src/vscode/src/settings-document.js";

class ScriptedModel extends Model {
  replies: boolean[] = [];
  requests: string[] = [];
  evaluations: string[] = [];
  override getConfig() {
    return {};
  }
  override updateConfig() {}
  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncIterable<ModelStreamEvent> {
    const text = JSON.stringify(messages);
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (
      options?.toolSpecs?.some(
        (tool) => tool.name === "strands_structured_output",
      )
    ) {
      this.evaluations.push(text);
      const passed = this.replies.shift() ?? false;
      yield {
        type: "modelContentBlockStartEvent",
        start: {
          type: "toolUseStart",
          name: "strands_structured_output",
          toolUseId: "judge",
        },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify(
            passed ? { passed } : { passed, feedback: "Include a summary." },
          ),
        },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
    } else {
      this.requests.push(text);
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: "Draft" },
      };
      yield { type: "modelContentBlockStopEvent" };
      yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
    }
  }
}

test("goal command handles multiline goals, bare commands and ordinary prompts", () => {
  assert.equal(parseGoal("/goal"), "");
  assert.equal(parseGoal(" /GOAL one\ntwo "), "one\ntwo");
  assert.equal(parseGoal("/goals foo"), undefined);
  assert.equal(
    parseGoal(cliGoalPrompt("Task", "Result")!),
    "Task\n\nGoal: Result",
  );
  assert.equal(cliGoalPrompt(undefined, "Result"), "/goal Result");
  assert.equal(cliGoalPrompt("Task"), "Task");
  assert.equal(commandText(goalPrompt("Task")), "/goal Task");
  assert.ok(ACP_RESERVED_COMMAND_NAMES.has("goal"));
  assert.ok(
    acpSlashCommands([]).find((command) => command.name === "goal")?.input,
  );
});

test("goal retries on LLM feedback and detaches between turns", async () => {
  const model = new ScriptedModel();
  const judge = new ScriptedModel();
  judge.replies = [false, true, true];
  const agent = new Agent({ model, printer: false });
  let created = 0;
  registerGoalJudge(agent, async () => {
    created++;
    return judge;
  });
  const reports: string[] = [];
  const turn = (goal?: string) =>
    runAgentTurn(
      agent,
      goal,
      (message) => {
        reports.push(message);
        if (message.includes("Retrying")) assert.ok(isGoalRetry(agent));
      },
      () => agent.invoke(goal ? goalPrompt(goal) : "normal"),
    );
  const first = await turn("First goal");
  assert.equal(first?.passed, true);
  assert.equal(first?.attempts.length, 2);
  assert.equal(isGoalRetry(agent), false);
  assert.match(model.requests[1]!, /Include a summary/);
  assert.equal(
    [...transcriptMessages(agent.messages, "labels")].filter(
      (m) => m.role === "user",
    ).length,
    1,
  );
  await turn();
  assert.equal(created, 1);
  assert.equal(judge.evaluations.length, 2);
  assert.equal((await turn("Next goal"))?.attempts.length, 1);
  assert.match(judge.evaluations[2]!, /Next goal/);
  assert.equal(model.requests.length, 4);
  assert.equal(model.evaluations.length, 0);
  assert.equal(reports.length, 3);
});

test("default judge stops after five failed attempts and cancellation skips evaluation", async () => {
  const model = new ScriptedModel();
  const agent = new Agent({ model, printer: false });
  const result = await runAgentTurn(
    agent,
    "Try",
    () => {},
    () => agent.invoke("Try"),
  );
  assert.equal(result?.stopReason, "maxAttempts");
  assert.equal(model.evaluations.length, 5);
  await runAgentTurn(
    agent,
    "cancel",
    () => assert.fail("unexpected report"),
    async () => {
      for await (const event of agent.stream("cancel")) {
        if (event.type === "beforeInvocationEvent") agent.cancel();
      }
    },
  );
  assert.equal(model.evaluations.length, 5);
  await agent.invoke("normal");
  assert.equal(model.evaluations.length, 5);
});

test("goal judge selection survives settings edits independently of default", () => {
  const model = {
    name: "a",
    provider: "p",
    options: { model: "one" },
    goal: true,
  };
  assert.equal(NamedLlmConfigSchema.parse(model).goal, true);
  assert.equal(
    NamedLlmConfigSchema.safeParse({ ...model, goal: "yes" }).success,
    false,
  );
  const config = JSON.stringify({
    providers: [{ name: "p", provider: "openai", options: {} }],
    llms: [model],
  });
  const fields = { name: "b", provider: "p", model: "two" };
  const saved = saveConfigLlm(config, undefined, { ...fields, goal: "true" });
  const edited = saveConfigLlm(setDefaultConfigLlm(saved, "a"), "b", fields);
  assert.equal(JSON.parse(edited).llms[0].default, true);
  assert.equal(JSON.parse(edited).llms[0].goal, undefined);
  assert.equal(JSON.parse(edited).llms[1].goal, true);
  assert.equal(
    JSON.parse(saveConfigLlm(edited, "b", { ...fields, goal: "false" })).llms[1]
      .goal,
    undefined,
  );
});
