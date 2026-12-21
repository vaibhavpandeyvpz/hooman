---
title: Hooks
description: Run local commands at Strands agent lifecycle events.
---

Put command hooks in `~/.hooman/hooks.json` (or `$HOOMAN_HOME/hooks.json`). Hooks use the exact Strands event class names. They run in the main Hooman agent and are loaded when the agent is created.

```json
{
  "version": 1,
  "trustedProjects": ["/home/me/projects/my-app"],
  "hooks": {
    "format-after-edit": {
      "event": "AfterToolCallEvent",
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

Each matching command receives one JSON object on stdin, followed by EOF. Common fields are `version`, `event`, `hookId`, `cwd`, `sessionId`, and `transcript`. The session fields are included when there is a persisted session. `transcript` points to Hooman's `snapshot_latest.json`, not a JSONL transcript. It may not exist on the first invocation or reflect the current in-flight turn yet; the after-invocation hook runs after the session save hook.

| Event                   | When it fires                                                                     | Additional fields                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `BeforeInvocationEvent` | An agent invocation begins                                                        | None. Input messages are not sent.                                                                 |
| `AfterInvocationEvent`  | An invocation finishes, including error paths                                     | None. This event does not imply success.                                                           |
| `BeforeToolCallEvent`   | After Hooman's built-in guards and before ordinary tool approval and execution    | `tool.name`, `tool.callId`; `tool.input` if opted in.                                              |
| `AfterToolCallEvent`    | An individual tool call returns an outcome; background calls report at completion | Same tool fields plus `outcome`: `success`, `error`, or `cancelled`.                               |
| `AfterToolsEvent`       | Strands collects the tool batch's results                                         | `results`: array of `{ callId, status }`. A background dispatch acknowledgement is not completion. |
| `InterruptEvent`        | Strands pauses for an interrupt response                                          | `interrupt`: `{ id, name, source }`. This is not a general user-cancellation event.                |

`match.tools` is a list of exact tool names and applies only to individual tool-call events. Tool input is excluded unless `includeToolInput` is `true`. Raw tool outputs, prompts, and interrupt reasons are not sent.

Only `BeforeToolCallEvent` can change execution. Exit successfully with no output or print `{"decision":"proceed"}` to keep normal approval behavior. Print `{"decision":"block","reason":"Generated files should not be edited"}` to block the call. A hook cannot approve the tool. For other events, stdout is ignored.

`timeoutMs` defaults to 5000 and accepts 1–60000. Command failures and invalid decision JSON warn by default. Set `onError: "block"` on a before-tool hook to block on those errors. Matching hooks run in config order per event; a blocking decision stops that event's remaining command hooks.
