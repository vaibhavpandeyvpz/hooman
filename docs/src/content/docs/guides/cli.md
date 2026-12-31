---
title: CLI
description: hooman chat, setup, exec, daemon, config, passwords, secrets, session modes and flags — the terminal surface of the full-stack agent.
---

![Hooman CLI chat session](/hooman/screenshots/ask-mode.png)

Hooman ships as a single `hooman` binary with five surfaces on the same agent core: first-run `setup`, interactive `chat`, one-shot `exec`, channel-driven `daemon`, and an [`acp`](/hooman/guides/acp/) agent for editor clients. Local-first, BYOK, and MIT licensed — the same runtime as VS Code and Design mode.

## `hooman setup`

Create `~/.hooman/config.json` with a guided wizard with an inference provider and optional search. Choose **Skip web search** to disable it. Hosted search providers with keys are checked with a one-result probe. The wizard writes all available chat LLMs for the chosen provider (preferred model first as `default`).

```bash
hooman setup
```

Running `hooman` with no arguments also opens setup when `config.json` is missing, then starts chat. Re-run `hooman setup` anytime to recreate home config (it overwrites `~/.hooman/config.json`). For day-to-day edits without rewriting the file from scratch, use [`hooman config`](#hooman-config) or chat `/config`.

## `hooman chat`

Start an interactive stateful chat session.

```bash
hooman
# if ~/.hooman/config.json exists — equivalent to:
hooman chat
```

Optional initial prompt:

```bash
hooman chat "Help me prioritize the next task"
```

Shared agent flags (also on `exec`; `daemon` accepts all but `--continue`, since it owns many ACP sessions rather than one):

```bash
hooman chat --session my-session
hooman chat --continue          # or -C — resume latest project session
hooman chat --mode ask          # or -m
hooman chat --model "Gemma 4 E2B (Q4_K_M)"
hooman chat --effort medium     # off | minimal | low | medium | high
hooman chat --yolo              # auto-approve tool calls
```

The compact status bar shows the active mode, model, context usage and elapsed time. Watch for **YOLO**, **Mic** and **MCP!** indicators. Use `/status` to toggle detailed usage, including token counts, cost, tools, skills and MCP connectivity.

In longer menus, press `/` to filter, use arrow keys or Page Up and Page Down to navigate, and press Enter to select. Ctrl+U clears the filter. In voice settings, Space toggles a setting and saves immediately. In a model editor, press Enter on **Advanced options** to expand or collapse it. Filtering also finds hidden fields. Save changes before leaving the editor.

Approval prompts explain what **Always allow** saves. Check the tool name and scope before granting ongoing access. **Allow once** applies to the current call only.

### Chat commands

Type `/` inside a chat session to discover slash commands:

| Command       | Purpose                                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/help`       | Show keyboard shortcuts and available commands.                                                                                                                                                        |
| `/agents`     | View [subagent transcripts](/hooman/guides/tools/#subagents). Switch with ← and →, scroll with ↑ and ↓ or Page Up/Down, expand with Ctrl+O, stop the selected run with S and return with Esc.          |
| `/tools`      | Press Ctrl+O in chat to expand or collapse recent tool previews inline. Use `/tools` to browse completed calls with ← and →. Scroll input and results with ↑, ↓ or Page Up/Down. Esc closes the panel. |
| `/status`     | Toggle detailed session statistics.                                                                                                                                                                    |
| `/model`      | Pick or set the chat model for this session.                                                                                                                                                           |
| `/effort`     | Set session effort (`off`, `minimal`, `low`, `medium`, `high`); Shift+Tab cycles it.                                                                                                                   |
| `/mode`       | Switch session mode (`agent`, `ask`, `plan`, `design`); see [Modes](/hooman/guides/modes/).                                                                                                            |
| `/yolo`       | Toggle auto-approve of tool calls (`on` / `off`).                                                                                                                                                      |
| `/goal`       | Run one task with LLM feedback and retries.                                                                                                                                                            |
| `/init`       | Generate or refresh `AGENTS.md` for the current project.                                                                                                                                               |
| `/trust`      | Enable project hooks, MCP servers and saved approvals.                                                                                                                                                 |
| `/compact`    | Compact the conversation history now and persist the result.                                                                                                                                           |
| `/new`        | Start a fresh chat session.                                                                                                                                                                            |
| `/sessions`   | Browse and resume saved sessions.                                                                                                                                                                      |
| `/tasks`      | List active [background shell jobs](/hooman/guides/tools/#shell) and stop one.                                                                                                                         |
| `/voice`      | Toggle [voice chat](/hooman/guides/voice/). Use `/voice on` or `/voice off` to set it explicitly.                                                                                                      |
| `/voice test` | Transcribe one utterance without sending it to the chat agent.                                                                                                                                         |
| `/config`     | Launch the [configuration workflow](#hooman-config).                                                                                                                                                   |

User-installed and project [skills](/hooman/guides/skills/#install-and-run-a-skill) can also appear as `/name` commands. Ask for bundled skills in natural language.

While background jobs are running, the composer chrome also shows a compact count (`N background jobs · /tasks to stop`).

### Goals

Use `/goal <desired outcome>` in chat, VS Code, desktop or an ACP client. You can also start a goal from the command line.

To set a goal while a turn is running, queue `/goal <desired outcome>`. In CLI chat, press Enter again with an empty prompt. In VS Code and desktop, choose **Steer now**. The agent continues the same turn and shows the goal and attempt count above the composer. Steering with another `/goal` replaces the goal and starts a fresh attempt and time budget. Ordinary steering keeps the active goal.

```bash
hooman chat --goal "Explain the authentication flow in three short steps"
hooman exec "Draft release notes" --goal "Group changes by impact and cite the relevant files"
hooman exec --goal "Summarize the latest commit in one sentence"
```

The selected mode and tool approvals still apply. After each attempt, an LLM judge reviews the goal and conversation transcript, including summarized tool activity. If the judge finds gaps, Hooman retries with its feedback. The limit is five total attempts with a ten-minute budget checked between attempts. A goal ends with that turn. Ordinary messages skip the judge.

The judge makes additional model calls. Its verdict is an assessment of the available evidence. You can choose a [separate judge model](/hooman/guides/configuration/models/#goal-judge). In `exec`, stdout contains only the final response, stderr reports progress and the exit code is nonzero if the goal remains unmet.

## `hooman exec`

When stderr is a terminal, long-running tools report elapsed time after five seconds and at increasing intervals up to one minute. Progress pauses for approvals and questions. Each completed call reports its name, outcome and duration. Redirect stdout to capture the response.

Run a single task, without an interactive session. Accepts the same shared flags as `chat` (`--session`, `--continue`, `--mode`, `--effort`, `--model`, `--goal`, `--yolo`). Choose the mode with `--mode` before starting the run; `switch_mode` is unavailable in `exec`, even with `--yolo`.

```bash
hooman exec "Summarize the current repository"
hooman exec "What changed?" --session my-session
hooman exec "Map the architecture" --mode ask --effort low
hooman exec "Summarize this repo" --yolo
```

### Desktop notifications

Local interactive chat and exec runs can show alerts for questions, approvals and completed turns. To suppress them without changing terminal output, use `hooman --quiet chat` or `hooman --quiet exec "Summarize the changes"`. Redirected, CI and SSH runs stay quiet. VS Code uses alerts when its window is unfocused. Respond to questions and approvals inside Hooman.

On macOS 13+, Hooman downloads and caches a pinned, verified copy of Alerter on the first eligible alert. **Show**, **Review approval** and **Answer in Hooman** bring VS Code or a recognized terminal to the front. If Alerter is unavailable, Hooman shows an informational alert. Windows and Linux use `node-notifier` with native fallbacks.

## `hooman daemon`

Run a long-lived daemon that **always** subscribes to MCP servers advertising the `hooman/channel` capability, and multiplexes every distinct conversation over one supervised ACP agent process (`hooman acp`) instead of one shared agent. Each channel's `hooman/session` (falling back to `--session`, then a stable `server:channel` key) maps to its own ACP session, so unrelated conversations run and get approved concurrently while messages for the same conversation stay strictly ordered. See [MCP Channels](/hooman/guides/mcp/channels/) for the full automation model.

![Hooman daemon dashboard](/hooman/screenshots/daemon-command.png)

When stdout is an interactive terminal, `hooman daemon` renders a live kanban-style dashboard instead of a scrolling log: **Idle** (sessions holding a slot with no active turn), **In progress** (queued, waiting for a slot, setting up, generating, running a tool, or awaiting approval), and **Disposed** (the 10 most recently closed sessions, with a reason — idle timeout, pool pressure, shutdown, or an ACP child restart). Each card shows the session name, elapsed time, status and a short preview. Press `Enter` for session identifiers, token counts, context usage, speed and cost when available. The header tracks channel/MCP/ACP-child health, pool occupancy, and aggregate usage. Use `←`/`→` to switch lanes, `↑`/`↓` to select and scroll through cards, `Enter` to inspect a snapshot of the selected session, `Esc` to close it, `l` to toggle a diagnostics drawer, and `q` or Ctrl+C to stop the daemon gracefully. Pass `--no-dashboard`, or run with stdout redirected/piped (services, CI, `launchd`/`systemd`), to keep the original plain-text log output instead.

Use `--goal <text>` to apply a goal to each incoming channel request, or send `/goal <desired outcome>` for a single request. Avoid goals that would repeat irreversible actions.

Accepts `-s/--session` (fallback conversation id, not `--continue` — daemon owns many ACP sessions, so "latest session" has no single meaning), `-m/--mode`, `--effort`, `--model`, `--goal`, `--yolo`, `--session-idle <seconds>`, `--max-active-sessions <count>`, `--mcp-proxy-port <port>`, `--debug` for raw notification payloads, and `--no-dashboard` to force plain-log output in a TTY.

```bash
hooman daemon
hooman daemon --session my-daemon
hooman daemon --mode agent --model "Claude Sonnet" --effort medium
hooman daemon --yolo
hooman daemon --session-idle 600 --max-active-sessions 16
hooman daemon --debug
hooman daemon --no-dashboard
```

## Session mode

`exec`, `chat`, and `daemon` accept **`-m` / `--mode`**. Full details for each mode:

- [Agent](/hooman/guides/modes/agent/) (default) — full tool surface including shell
- [Plan](/hooman/guides/modes/plan/) — plan document + checklist; leave only with approval
- [Ask](/hooman/guides/modes/ask/) — read-oriented Q&A and exploration
- [Design](/hooman/guides/modes/design/) — HTML artifacts, preview, and export to PDF / PowerPoint-ready `.pptx` / Figma-ready `.fig` / `.deck` / Sketch-ready `.sketch`

See the [Modes overview](/hooman/guides/modes/). In `chat`, `/mode` switches between them. ACP and the VS Code extension expose the same values; **Yolo** is a separate boolean (CLI `/yolo` / `--yolo`, ACP `yolo`) and is not a mode.

`--model` selects a named entry from `config.json` `llms` (and persists it as the default when that entry exists in the home config). `--effort` sets the initial effort for this invocation only. New and resumed chats start off by default. Use `/effort` to change it for the current session, even if you switch models. Titles never inherit chat effort.

## `hooman project trust`

Run `hooman project trust` inside a project or use `/trust` in chat. Review the project’s hooks, MCP servers and [saved approvals](/hooman/guides/tools/#approvals) first. They can allow commands to run as your user. Hooman saves [project trust](/hooman/guides/configuration/hooks/#trust-a-project) for the nearest Git root, or the current directory outside Git. Start a new chat to load them.

## `hooman sessions`

List and inspect saved CLI sessions for the current project.

Switching or leaving a CLI chat releases its llama.cpp context. On close, Hooman gives memory extraction up to 2.5 seconds to finish. Conversation history is saved independently. Setup sets `"promptCache": true` in the llama.cpp provider options so reopened sessions can reuse [local KV snapshots](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching). Omit the field or set it to `false` to disable caching in memory and on disk.

```bash
hooman sessions list
```

To find an earlier decision without resuming the session, ask Hooman to [search past conversations](/hooman/guides/tools/#search_sessions) for a distinctive phrase.

## `hooman passwd` and `hooman secret`

Use `passwd` for a login with optional username and app metadata. Use `secret` for a single OS credential. Run create and update in a private terminal. Hooman prompts for values with input hidden.

```bash
hooman passwd create work/calendar --username alice --app Calendar
hooman passwd search calendar
hooman secret create staging:deploy_token
hooman secret list
```

Both commands support `create`, `list`, `search`, `get`, `update` and `delete`. **Get prints the value** by default. **Delete is immediate**. See [Passwords and secrets](/hooman/guides/credentials/) for field updates, JSON output, storage and recovery.

In Agent mode, ask Hooman to operate a [website](/hooman/guides/browser/) or [desktop app](/hooman/guides/computer/) and fill an authorized field by saved name. These tools require `tools.shell.enabled`.

## `hooman config`

In long setup and settings menus press `/` to filter and `Ctrl+U` to clear. Skill search includes descriptions. On an MCP server, press `T` outside filter mode to connect and count available tools. Testing a local server can launch its configured command. The same check is available with `hooman mcp status --test <server>`. Add `--file <path>` to select a single MCP file.

Open **Models → Providers** to save credentials, base URLs and connection settings once. Choose **LLMs**, **Decisions**, **Transcription** or **Voice** to manage models independently. Choose **Add model**, enter a name, select a compatible provider and save. Use **Set default** to switch models. In the CLI, open a saved model and choose **Save and set default**. To delete a default, select another first. Removing the last decision model turns routing off.

Use **Models → Decisions → Enable voice decisions** to route confirmed transcripts. Turning routing off preserves the saved models. The top-level **Voice** settings control when to speak and which window details to share. Choose **Manage voice models** there to open **Models → Voice**. Restart voice to apply changes.

Under **Models**, choose audio.cpp for on-device transcription or spoken replies. Setup selects Cohere Transcribe 2.0 Nano and Pocket TTS with Alba. The first `/voice test` downloads only the recognizer and runtime. `/voice on` also prepares the selected speech model and voice when playback is enabled. Watch the download progress in chat. Choose other [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or enter a local model path in Models.

Under **Models → Voice**, OpenAI and Gemini offer **Speech transport**. **Auto** tries HTTP first and can switch to Realtime on the same connection. Select **Speech API** for HTTP only or **Realtime** for a live WebSocket session. Enter the exact model ID or deployment alias. **Stream speech audio** controls when playback starts. Restart voice after saving.

Open the interactive configuration UI (same workflow as chat `/config`). Pass **`-d` / `--debug`** to dump the merged runtime `config.json` for the current working directory instead (credential-like values redacted).

```bash
hooman config
hooman config --debug
```

It currently lets you:

- manage general settings such as name, prompts, tools, compaction, and CLI thought display
- manage models and providers with field-by-field editors, including per-LLM metadata overrides
- skip web search or choose a provider and set its API key (DuckDuckGo needs no key)
- toggle bundled harness prompts (`behaviour`, `communication`, `execution`, `guardrails`)
- edit `instructions.md` in your `$VISUAL` / `$EDITOR` (cross-platform fallback included)
- add, edit, and delete MCP servers with field-by-field editors and confirmation
- search, install, refresh, and remove [skills](/hooman/guides/skills/)

From inside a `chat` session, `/config` launches the same UI on the alternate screen buffer and restores the chat on exit (re-bootstrapping so config changes apply).

### Feature flags

Runtime tool and prompt switches, controlled from `config.json` (see [Configuration](/hooman/guides/configuration/)):

- `search.enabled`, `search.provider` (`brave`, `duckduckgo`, `exa`, `firecrawl`, `litellm`, `serper`, or `tavily`), plus per-provider options — see [Search](/hooman/guides/configuration/search/)
- `prompts.behaviour`, `prompts.communication`, `prompts.execution`, `prompts.guardrails` — see [Prompts](/hooman/guides/configuration/prompts/)
- `tools.todo.enabled`, `tools.fetch.enabled`, `tools.filesystem.enabled`, `tools.shell.enabled`, `tools.sleep.enabled`, `tools.subagents.enabled` — see [Tools](/hooman/guides/configuration/tools/)

## MCP auth commands

Remote MCP OAuth helpers, independent of `hooman config`:

```bash
hooman mcp auth <server> [--file <path>] # OAuth login for a configured MCP server
hooman mcp logout <server>              # Clear stored OAuth credentials
hooman mcp logout <server> --scope all  # Scope: all, client, tokens, discovery
hooman mcp status                       # Show MCP server auth status
```

See [MCP OAuth](/hooman/guides/mcp/#oauth) for the full flow.
