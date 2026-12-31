---
title: Agent SDK
description: Build a coding assistant in JavaScript or TypeScript. Run a local model, stream replies, resume sessions and add tools with Hooman.
---

Use `hoomanjs/sdk` in a Node.js 24+ application. It runs the agent in your process and uses the same project settings, tools and models as Hooman Desktop. You can keep using the low-level exports from `hoomanjs` in existing applications.

The [`hooman exec` command](/hooman/quickstart-cli/) uses the same `exec()` function as your application. Import `create` and `exec` from `hoomanjs/sdk` for a focused API or from `hoomanjs` alongside the low-level exports.

## Run a prompt

Install the package in your project. If you already use Hooman Desktop or the CLI, the SDK picks up your model from `~/.hooman`.

```sh
npm install hoomanjs
```

For a new profile, run `npx hooman setup` and choose a [local model](/hooman/guides/configuration/models/). The first request may download model weights. You can also supply a model directly in code as shown below.

Save this example as `review.mjs` and run `node review.mjs` from the project you want to inspect.

```js
import { exec } from "hoomanjs/sdk";

const result = await exec("How do I run the tests in this project?", {
  mode: "ask",
});

console.log(result.text);
```

`exec` opens a session, runs one prompt and closes the session, including on errors. The result includes the final answer in `text`, a `sessionId`, the model’s `stopReason` and token `usage` when available. Check the stop reason before treating an answer as complete. For example, `limitTurns` means the agent reached the turn budget.

## Stream a conversation

Use `create` for multiple turns. Each agent works in a single project. Set `cwd` to choose a directory without changing the working directory of your Node.js process.

```js
import { create } from "hoomanjs/sdk";

const agent = await create({
  cwd: process.cwd(),
  mode: "ask",
  instructions: "Cite the relevant file paths in each answer.",
});

try {
  await agent.run("Find the entry point for this project.");
  for await (const event of agent.stream("Which modules does it load first?")) {
    if (event.type === "text") process.stdout.write(event.text);
    if (event.type === "done") console.log("\nSession", event.result.sessionId);
  }
} finally {
  await agent.close();
}
```

| Event        | Payload                                                            |
| ------------ | ------------------------------------------------------------------ |
| `text`       | A text fragment, including any commentary before tool calls.       |
| `tool-start` | Call `id`, tool `name` and `input`. A request may still be denied. |
| `tool-end`   | Matching `id`, `name` and `success` flag.                          |
| `done`       | The final `result`, in the same format as `run()`.                 |

Wait for one turn to finish before starting the next on the same agent. Breaking out of the loop cancels the unfinished turn. Calling `close()` releases the model context and MCP connections. You can also use `await using agent = await create()` in environments that support async disposal.

To continue later, pass the saved `sessionId` and the same `cwd` to `create` or `exec`. Pass your tools, instructions and mode again when resuming. Use separate sessions for concurrent work.

## Add a tool

`defineTool` infers the input type from the Zod schema and validates arguments before execution. Return a JSON value. The execution context contains the absolute `cwd`, the `sessionId` and an abort `signal` you can pass to I/O operations.

```js
import { defineTool, exec, z } from "hoomanjs/sdk";

const tickets = new Map([[42, "Reject trips with zero elapsed time"]]);
const lookup = defineTool({
  name: "lookup_ticket",
  description: "Read a ticket by number.",
  inputSchema: z.object({ ticket: z.number().int().positive() }),
  execute({ ticket }) {
    return tickets.get(ticket) ?? "Ticket not found";
  },
});

const result = await exec("Look up ticket 42 and suggest a test.", {
  tools: [lookup],
  approve: ({ toolName }) => toolName === lookup.name,
  limits: { turns: 4 },
});

console.log(result.text);
```

Additional tools need unique names. Use the default `agent` mode to make them available. The model decides when to call them.

### Approvals and project trust

The SDK uses Hooman’s normal [tool permissions](/hooman/guides/tools/). When a call needs approval, `approve` receives its name, input, prompt and preview. Return `true` to allow that call once. When `request.alwaysScope` is present, returning `"always"` saves the displayed rule in the trusted project’s `.hooman/allowlist.json`. Otherwise `"always"` applies to that call only. A missing callback, a rejection or a thrown error denies the request.

The callback only runs for requests that would normally prompt. Built-in read operations, existing permissions and configured hooks may already allow an action. Use trusted project directories and review the profile’s hooks, plugins and MCP servers. The project directory does not sandbox your code. Avoid logging sensitive tool inputs.

## Add MCP servers, plugins and skills

Supply extensions when you call `create()` or `exec()`. Relative paths resolve from `cwd`. This example assumes your project contains a local MCP server and an Agent Plugin.

```js
import { create } from "hoomanjs/sdk";

const agent = await create({
  mcpServers: {
    tickets: { type: "stdio", command: "node", args: ["tools/tickets.mjs"] },
  },
  plugins: ["./plugins/review"],
  skills: [
    "./skills/release/SKILL.md",
    {
      name: "regression-check",
      description: "Check a bug fix for regressions.",
      instructions: "Identify the failing case and propose a test for it.",
    },
  ],
});

try {
  const result = await agent.run("Use regression-check on the latest change.");
  console.log(result.text);
} finally {
  await agent.close();
}
```

- `mcpServers` uses the named server map from [MCP configuration](/hooman/guides/mcp/). A session entry overrides a profile server of the same name. The SDK waits up to ten seconds for explicitly supplied servers before the first turn. A connection failure rejects session creation.
- `plugins` accepts local [Agent Plugin](/hooman/guides/plugins/) directories containing `plugin.json`. Only pass directories you trust. Plugins can start processes and run hooks. These directories are loaded directly without installing or changing the plugin registry.
- `skills` accepts inline definitions, individual skill directories or paths to `SKILL.md`. The agent sees the descriptions and can load instructions as needed.

These options extend your existing profile for this session. Omit them to use normal profile and project discovery.

## Configure a model in code

Use `model` to choose a named model from your profile. To connect to an existing Ollama server without running setup, supply `config` instead. Replace `qwen3` with a model installed on your server.

```js
import { LlmProvider, exec } from "hoomanjs/sdk";

const result = await exec("Summarize the README.", {
  mode: "ask",
  config: {
    providers: [
      {
        name: "local",
        provider: LlmProvider.Ollama,
        options: { baseURL: "http://127.0.0.1:11434" },
      },
    ],
    llms: [{ name: "small", provider: "local", options: { model: "qwen3" } }],
    search: { enabled: false },
  },
});

console.log(result.text);
```

Options apply to this session. `config` replaces the top-level fields you supply in memory, including whole lists. It leaves the saved model configuration unchanged. Transcripts and project memory still use the Hooman profile. Set `HOOMAN_HOME` before starting Node.js to use a separate profile.

## Bound a run

Pass `signal` and `limits` to `exec` or as the second argument to `agent.run` and `agent.stream`.

```js
const result = await agent.run("Review the latest test changes.", {
  signal: AbortSignal.timeout(60_000),
  limits: { turns: 5, outputTokens: 2000 },
});
```

`turns` bounds model calls, `outputTokens` bounds generated tokens and `totalTokens` includes input. Aborting rejects the turn. Providers and custom tools must honor cancellation to stop in-flight work. Already completed actions remain in effect.

## Evaluate a goal

Pass `goal: true` to `exec` or `agent.run` to have Hooman judge the result and retry with feedback. Use `goalMet` to distinguish a completed goal from one that ran out of attempts. Goal evaluation can make additional model calls.

```js
import { exec } from "hoomanjs/sdk";

const result = await exec("Explain how to reproduce the first failing test.", {
  goal: true,
  onGoalProgress: (message) => console.error(message),
});
if (!result.goalMet) process.exitCode = 1;
console.log(result.text);
```

## Session options

| Option                            | What it controls                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `cwd`                             | Project directory. Defaults to the current working directory.                                                   |
| `sessionId`                       | A new or existing project session ID. Omit to generate a UUID.                                                  |
| `model`, `config`                 | Named model and in-memory [configuration](/hooman/guides/configuration/models/) overrides.                      |
| `mode`                            | `agent` (default), `ask`, `plan` or `design`.                                                                   |
| `effort`                          | Optional reasoning level of `minimal`, `low`, `medium` or `high` on supported models.                           |
| `instructions`                    | Additional system instructions for every turn.                                                                  |
| `tools`                           | Application tools made with `defineTool`.                                                                       |
| `approve`                         | Synchronous or asynchronous approval callback.                                                                  |
| `yolo`                            | Skip discretionary prompts for this session, like the CLI’s `--yolo`. Defaults to `false`, including on resume. |
| `mcpServers`, `plugins`, `skills` | Additional session capabilities.                                                                                |
| `host`                            | Optional terminal printing, desktop notifications, questions, browser opening and tool progress callbacks.      |
