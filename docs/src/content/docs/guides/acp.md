---
title: ACP
description: Running Hooman as an Agent Client Protocol agent — sessions, config options, usage_update, and client integration.
---

Run Hooman as an [Agent Client Protocol](https://agentclientprotocol.com) (ACP) agent over stdio, for editors like Zed and the [Hooman VS Code extension](/hooman/guides/vscode/):

```bash
hooman acp
```

## Terminal authentication

Clients that send `clientCapabilities.auth.terminal: true` receive the [terminal authentication](https://agentclientprotocol.com/protocol/v1/authentication#terminal-authentication) method `hooman-setup`. If neither the profile nor the project has a configuration file, opening a session returns `auth_required` (`-32000`).

Append `--setup` to the configured agent command (for example, `hooman acp --setup`) and run it in a separate interactive terminal with the same profile. The `hooman setup` wizard lets you choose a local model or configure a provider. Completing the wizard writes the profile's `config.json`, replacing any existing settings.

After a zero exit code, reconnect, initialize and retry the session request. Cancellation or failure returns a nonzero exit code. The client should never send this method to the `authenticate` RPC.

Clients without terminal authentication can use the built-in local defaults or run `hooman setup` manually.

## Session semantics

- ACP session metadata is indexed in the active project's `sessions/acp/sessions.jsonl` — an append-only JSONL patch log (last record wins per session id, deletes are tombstones) holding only protocol-facing metadata: `cwd`, title, client user id, session-scoped MCP servers, vscode flag, yolo/mode/model.
- Conversation history is **not** duplicated there: the Strands `SessionManager` snapshot (`sessions/<session-id>/snapshot_latest.json`) is the single source of truth for messages, restored during `agent.initialize()` on `session/load`/`resume` and saved on every turn.
- Closing a session releases its llama.cpp context. Hooman allows up to 2.5 seconds for memory extraction. Idle sessions can also release their context under GPU memory pressure. Setup enables llama.cpp prompt caching with `"promptCache": true` in provider options. Omitting it disables reuse in memory and on disk. See [sessions and prompt caching](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching).
- ACP uses the MCP servers the client supplies on `session/new` and `session/load`. Desktop and the VS Code extension also load the home MCP file and [trusted project files](/hooman/guides/configuration/hooks/#trust-a-project). VS Code uses Workspace Trust. Desktop shares the CLI’s saved decision. Session servers take precedence when names match.
- `session/new` and `session/load` support `_meta.userId`.
- Session mode is advertised as a session config option (`mode`: `agent`, `plan`, `ask`, or `design`) — see [Session mode](/hooman/guides/cli/#session-mode). Yolo is a separate boolean option, not a mode value.

## Session config options

Hooman advertises ACP [session config options](https://agentclientprotocol.com/protocol/v1/session-config-options) so clients can render pickers without hardcoding Hooman-specific UI:

| Id       | Name             | Category       | Type      | Purpose                                                                              |
| -------- | ---------------- | -------------- | --------- | ------------------------------------------------------------------------------------ |
| `model`  | Model            | `model`        | `select`  | Active named LLM from `config.json`.                                                 |
| `effort` | Reasoning Effort | `model_config` | `select`  | `off` / `minimal` / `low` / `medium` / `high` for this session only (default `off`). |
| `mode`   | Session Mode     | `mode`         | `select`  | `agent` / `plan` / `ask` / `design` — tool surface and permission behaviour.         |
| `yolo`   | Yolo             | `model_config` | `boolean` | Auto-approve tool calls without prompting (default `false`).                         |

`effort` and `yolo` use the `model_config` category so clients group them with secondary model controls alongside the primary Model selector, not as peers of Session Mode. Clients should keep any legacy `modes` field in sync with `mode` during the protocol transition.

## Cancellation

When the client cancels a turn (`session/cancel` / stop):

- Pending `session/request_permission` prompts are resolved as cancelled so the agent does not wait on a dismissed approval.
- In-flight tool work is interrupted according to the ACP cancellation model; the [VS Code extension](/hooman/guides/vscode/) also marks unfinished tool cards as cancelled in the UI (ACP itself has no separate cancelled tool status).

## Session titles

Session list titles are AI-generated from the first user prompt by a Strands plugin registered on every agent, falling back to the first prompt line on failure. ACP sets an echo-derived placeholder title on the first prompt; once the generated title lands it patches the ACP session index and pushes a `session_info_update` to the client.

## Usage updates

Each turn ends with a `usage_update` carrying:

- `used` / `size` — context-window utilization (`size` is `0` when the model's metadata can't be resolved)
- `cost` — cumulative session cost (omitted when unresolved)
- the latest request's token totals under `_meta["hoomanjs/tokens"]`

`size` and `cost` come from the model's [LLM metadata](/hooman/guides/configuration/models/#llm-metadata) (models.dev-backed). A model switch pushes a fresh `usage_update` immediately so clients can rescale right away.

## Ask-user questions

An ordinary `ask_user` question is presented as a `session/request_permission` request whose options are the answer choices plus Dismiss, tagged `_meta["hoomanjs/ask_user"]` so clients like the VS Code extension can render a question-styled card instead of the generic shield permission card. See [Tools](/hooman/guides/tools/#across-surfaces).

[Masked prompts](/hooman/guides/credentials/#masked-prompts) take a separate path. The VS Code client advertises `clientCapabilities._meta["hoomanjs/ask_secret_v2"] = true` and handles `_hoomanjs/ask_secret_v2` with `sessionId` and `question`. A compatible client must collect masked input and return the answer privately to the agent process. Keep request and response logging off for this exchange. Without the capability, the tool reports that masked input is unavailable.

## Custom methods

Hooman Desktop and the VS Code extension use the following custom ACP methods. Other clients can implement them too.

| Method                     | Purpose                                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `_hoomanjs/voice`          | Start or stop [voice capture](/hooman/guides/voice/) on the ACP host and receive session-scoped events.                          |
| `_hoomanjs/ask_secret_v2`  | Request masked input from an opted-in client.                                                                                    |
| `open_in_browser`          | Ask the client to open a design preview using `sessionId` and `url`.                                                             |
| `_hoomanjs/model_retry`    | Report retry countdowns and attempts for a session.                                                                              |
| `_hoomanjs/update_session` | Update a saved session by `sessionId` with optional `title`, `pinned` and `archived` fields.                                     |
| `_hoomanjs/window_focus`   | Notify the agent of client window focus using `focused` for desktop notification handling.                                       |
| `_hoomanjs/rewind_session` | Turn revert: splice agent history back to a prior user turn's in-memory checkpoint (`messageId`).                                |
| `_hoomanjs/model_download` | Notification stream for local llama.cpp weight downloads (progress for the download strip in VS Code).                           |
| `_hoomanjs/stop_subagent`  | Stop one [subagent](/hooman/guides/tools/#subagents) by `sessionId` and `id` from `tool_call_update._meta["hoomanjs/subagent"]`. |
| `_hoomanjs/stop_shell_job` | Stop a [background shell job](/hooman/guides/tools/#shell) by `jobId` (used by the VS Code Stop control).                        |

For `open_in_browser`, return `{}` on success. An unsupported or failed request reports an error to `preview_design` without launching an external browser. The preview server handles live reload. The [browser automation tool](/hooman/guides/browser/) operates independently.

Background shell job lifecycle updates are also pushed on tool/`session/update` traffic under `_meta["hoomanjs/shell_job"]` so clients can render an active-jobs strip without polling.

Rewind only works for turns that still have an in-memory checkpoint (not for replayed history). The VS Code extension pairs it with restoring workspace file edits from that turn onward — see [VS Code](/hooman/guides/vscode/).

### Voice capture

Check `agentCapabilities._meta["hoomanjs/voice"]` before enabling [voice](/hooman/guides/voice/). The microphone runs on the ACP host. No audio crosses stdio. VS Code enables capture only for local desktop sessions.

1. After a user gesture, request `_hoomanjs/voice` with `sessionId`, `action: "start"` and a fresh `generation` string. Add `test: true` for one test utterance.
2. Match notifications on the same method to both identifiers. Show status, speech and partial events transiently. Ignore empty events and reset on error.
3. Skip test transcripts and finals with `command` set to `cancel` or `off`. The server handles these controls. Send each other final exactly once through `session/prompt`, using `_meta["hoomanjs/steer"]` during an active turn.
4. Send `action: "stop"` with the same identifiers to end capture. Close the connection on client exit.

## Building an ACP client

Any ACP-compatible editor can drive Hooman by spawning `hooman acp` and speaking the protocol over stdio. The [VS Code extension](/hooman/guides/vscode/) is the reference client implementation in this repository — see its `acp-client.ts`, `fs-backend.ts`, and `terminal-backend.ts` for how the client-side `fs/*` and `terminal/*` capabilities are implemented against an editor's workspace APIs.
