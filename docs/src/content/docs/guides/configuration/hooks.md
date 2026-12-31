---
title: Hooks
description: Run commands on session, prompt and tool events using the Agent Plugins format.
---

Put `hooks.json` in `~/.hooman/` or `$HOOMAN_HOME`. Home, trusted project and [plugin hooks](/hooman/guides/plugins/#portable-hooks) use the same [Agent Plugins 1.1.0 schema](https://agent-plugins.org/schemas/1.1.0/hooks.schema.json) and [event protocol](https://agent-plugins.org/specification).

For example, put `review.mjs` next to this file to check proposed tool calls.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
  "hooks": {
    "PreToolUse": [{ "command": "node", "args": ["review.mjs"] }]
  }
}
```

**review.mjs**

```js
import { readFileSync } from "node:fs";

const { tool_name } = JSON.parse(readFileSync(0, "utf8"));
if (tool_name === "shell") {
  console.log(
    JSON.stringify({ decision: "deny", reason: "Use file tools instead." }),
  );
}
```

Each command runs in the directory containing its `hooks.json`. Use a bare executable name or a file starting with `./` inside that directory. Arguments are passed separately without a shell. Only plugins expand `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` in arguments.

## Trust a project

Review `.hooman/hooks.json`, `.hooman/mcp.json` and `.hooman/allowlist.json` before trusting a project. Trust enables project hooks, [MCP servers](/hooman/guides/mcp/) and [saved tool approvals](/hooman/guides/tools/#approvals).

- In terminal chat or Desktop, use `/trust` for the open project. You can also run `hooman project trust` from the project. Start a new chat for changes to take effect.
- Desktop asks before the first new chat in a project with no saved decision. **Continue without trust** keeps all three disabled across restarts. Use `/trust` later to enable them.
- VS Code follows [Workspace Trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust) independently. The workspace must cover the project root. In VS Code, `/trust` opens the editor’s trust settings and leaves Hooman’s saved flag unchanged.

To revoke a CLI or Desktop grant, set the project’s `trusted` value to `false` in `~/.hooman/projects.json` and close existing sessions.

Hooman keeps the same project ID when you change trust. A registry entry looks like this.

```json
{
  "projects": {
    "/home/me/projects/my-app": {
      "id": "139515e2-e1f9-452a-b93a-ef52221800c5",
      "trusted": true
    }
  }
}
```

**Trust grants permission to run project code as your user.** Review hook commands and MCP servers after repository updates. Hooks can receive prompts, tool inputs and results. A `PreToolUse` handler can satisfy a discretionary approval. Revoking trust leaves existing sessions and their loaded handlers running until you close them.

Hooman loads the home file, then adds handlers from each trusted `.hooman/hooks.json` between the Git root and the working directory. Outside Git, the working directory is the project root. Each handler is independent. There are no ID-based overrides. A malformed file is skipped. A bad event or handler leaves valid siblings active.

## Events and decisions

Each handler reads one JSON object from stdin with `hook_event_name`, `session_id` and the agent’s absolute working directory in `cwd`. Leave stdout empty for no opinion, or return one JSON object. Every matching handler receives the same input. Completion order does not affect decisions.

| Event              | Additional input                                         | Accepted output                                                |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------- |
| `SessionStart`     | None                                                     | `{"additional_context":"…"}` once per new session              |
| `UserPromptSubmit` | `prompt`                                                 | Additional context or `{"decision":"deny","reason":"…"}`       |
| `PreToolUse`       | `tool_name`, `tool_use_id`, `tool_input`, `tool_profile` | `{"decision":"allow"}` or `{"decision":"deny","reason":"…"}`   |
| `PostToolUse`      | Tool fields plus `tool_result`                           | `{"additional_context":"…"}`                                   |
| `Stop`             | `continuation_active`                                    | `{"decision":"continue","reason":"…"}` for one additional turn |

Denial wins across all handlers. An allow cannot bypass mandatory confirmations or built-in guards. Delegated subagents share the two tool events. Session, prompt and stop events run on the root agent.

## Hooman extensions

Optional handler settings belong under `extensions["com.vaibhavpandey.hooman"]`. For example, this home or project hook runs only for edits and blocks the call if the review fails.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
  "hooks": {
    "PreToolUse": [
      {
        "command": "node",
        "args": ["check-edit.mjs"],
        "extensions": {
          "com.vaibhavpandey.hooman": {
            "match": { "tools": ["edit_file", "write_file"] },
            "timeoutMs": 5000,
            "onError": "block"
          }
        }
      }
    ]
  }
}
```

- `timeoutMs` accepts 1–60000 and defaults to 10000. Output is limited to 256 KiB per stream.
- `onError` defaults to `"warn"`. Only `PreToolUse` accepts `"block"` for launch failures, timeouts, unsuccessful exits or invalid output.
- Home and project handlers also support `enabled: false` and exact `match.tools` filters on tool events. Plugin handlers run for every occurrence of their event.

## Updating older hooks

Replace `version: 1` with the exact `$schema` above and group commands in arrays by event. Update scripts to read the portable fields. Tool input is always present on tool events. The old `hookId`, `transcript`, `includeToolInput` and `outcome` fields are gone. Replace `block` decisions with `deny` and use empty stdout in place of `proceed`. Review project trust separately in `projects.json`.
