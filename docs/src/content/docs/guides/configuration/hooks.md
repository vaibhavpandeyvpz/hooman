---
title: Hooks
description: Run local commands when a session starts, a prompt arrives, a tool runs or a response ends.
---

Put command hooks in `~/.hooman/hooks.json` (or `$HOOMAN_HOME/hooks.json`). Hooman uses the five [Agent Plugins event names](https://agent-plugins.org/specification) for its main agent. The configuration, payloads and decisions described here use Hooman’s own version 1 command format. Hooman loads hooks when it creates the agent.

```json
{
  "version": 1,
  "trustedProjects": ["/home/me/projects/my-app"],
  "hooks": {
    "format-after-edit": {
      "event": "PostToolUse",
      "match": { "tools": ["edit_file", "write_file"] },
      "command": "/home/me/bin/format-after-edit",
      "includeToolInput": true
    }
  }
}
```

`command` must be an absolute executable path. `args` defaults to `[]`; arguments are passed as-is, without a shell or event-data substitution. Hooks run in the agent's working directory as the Hooman process user. They are not sandboxed and can access session files and the inherited environment. Only enable commands you trust.

## Project overlays

Add the absolute Git root (or the working directory outside Git) to `trustedProjects` in the **home file** to enable that checkout's hooks. Untrusted project files are ignored entirely. Trusting a checkout grants it the ability to run commands whenever the configured events fire, including after repository updates.

Hooman loads the home file first, then trusted `.hooman/hooks.json` files from the Git root down to the working directory. IDs are the keys inside `hooks`. An existing ID overrides fields recursively; arrays and scalars replace. A new ID adds a hook. Invalid overrides warn and keep the last valid definition; invalid new hooks are skipped. Set `enabled: false` to disable a rule explicitly.

```json
{
  "version": 1,
  "hooks": {
    "format-after-edit": { "timeoutMs": 15000 }
  }
}
```

## Events and payloads

Each matching command receives one JSON object on stdin, followed by EOF. Common fields are `version`, `event`, `hookId`, `cwd`, `sessionId`, and `transcript`. The session fields are included when there is a persisted session. The `transcript` path points to Hooman's `snapshot_latest.json`. It may be missing on the first turn or lag behind the current turn. `Stop` runs after the session save hook.

| Event              | When it fires                                                                            | Additional fields                                                       |
| ------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `SessionStart`     | Once before the first prompt of a new session                                            | None                                                                    |
| `UserPromptSubmit` | When a new user prompt starts a turn, excluding internal retries and interrupt responses | None                                                                    |
| `PreToolUse`       | After built-in guards and before tool approval and execution                             | `tool.name`, `tool.callId` and optionally `tool.input`                  |
| `PostToolUse`      | When an individual tool call returns an outcome, including background completion         | The same tool fields plus `outcome` (`success`, `error` or `cancelled`) |
| `Stop`             | When the agent finishes a response normally, after any internal retries                  | None                                                                    |

`match.tools` is a list of exact tool names and applies only to individual tool-call events. Tool input is excluded unless `includeToolInput` is `true`. Raw tool outputs and prompts are not sent.

Only `PreToolUse` can change execution. Exit successfully with no output or print `{"decision":"proceed"}` to keep normal approval behavior. Print `{"decision":"block","reason":"Generated files should not be edited"}` to block the call. A hook cannot approve the tool. For other events, stdout is ignored.

`timeoutMs` defaults to 5000 and accepts 1–60000. Command failures and invalid decision JSON warn by default. Set `onError: "block"` on a `PreToolUse` hook to block on those errors. Matching hooks run in config order per event. A blocking decision stops that event's remaining command hooks.

## Migrating existing hooks

Update the `event` field in each rule and any script that checks `event` on stdin. Hooman warns and skips rules that still use Strands class names.

| Previous name           | New name           | Timing                                                             |
| ----------------------- | ------------------ | ------------------------------------------------------------------ |
| `BeforeToolCallEvent`   | `PreToolUse`       | Unchanged                                                          |
| `AfterToolCallEvent`    | `PostToolUse`      | Unchanged                                                          |
| `BeforeInvocationEvent` | `UserPromptSubmit` | Fires for new prompts only. Use `SessionStart` for one-time setup. |
| `AfterInvocationEvent`  | `Stop`             | Fires on normal completion only.                                   |

Remove rules for `AfterToolsEvent` and `InterruptEvent`. Neither has a direct equivalent.
