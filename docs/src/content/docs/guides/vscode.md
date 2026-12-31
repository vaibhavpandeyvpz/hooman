---
title: VS Code
description: Native Hooman chat panel — full-stack agent in the activity bar with plan, design, MCP, and BYOK.
---

![Hooman VS Code chat panel](/hooman/screenshots/agent-mode.png)

`src/vscode/` ships a self-contained VS Code extension (`hoomanjs-vscode`) that bridges [`hooman acp`](/hooman/guides/acp/) into the editor with a native **Hooman chat panel** in the activity bar — the same open-source, local-first runtime as the CLI.

Works in **stable VS Code, VS Code Insiders, and compatible forks** — no proposed APIs and no special subscription required. Local-first and enterprise-friendly: your configuration, API keys, and sessions live in `~/.hooman` on your machine — no account, no telemetry. MIT licensed; bring your own keys or inference endpoints.

Install it from the **[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=VPZ.hoomanjs-vscode)**, or see the [VS Code quickstart](/hooman/quickstart-vscode/) for step-by-step setup.

## Features

- **Streaming chat** with full markdown rendering (including clickable links, tables, and live **Mermaid** diagrams from fenced `mermaid` code blocks), and collapsible thinking (with a "thought for Xs · ~N tokens" summary).
- **Multi-tab sessions**: work several chat sessions side by side in the same panel via a tab strip — switch tabs while a turn runs. Closing a tab cancels its active turn. Local llama.cpp chats share loaded weights. Setup enables [prompt caching](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) with `"promptCache": true` in provider options. Leave the field blank or set it to `false` to disable caching in memory and on disk.
- **Tool-call cards** with live status — shell commands stream their output into the card as they run. Long-running commands can detach as **background terminals**; a strip above the composer lists them with status and a **Stop** control (see [shell background jobs](/hooman/guides/tools/#shell)). Failed requests that Hooman retries show a **retry card** with attempt count and backoff instead of silently failing. Stopping a turn cancels pending permission prompts and marks unfinished tool cards as cancelled. The transcript also sticks to the bottom while you follow a live turn (and when you send a new message).
- **Review every edit**: files the agent writes appear in a pinned **Changes** panel. Click a file to open a native diff against its pre-edit baseline, then **Keep** or **Undo** each change (or all at once). Edits go through undo-able workspace edits, and the agent sees your unsaved buffers.
- **Plan checklist** pinned above the transcript, updated live as the agent works through it, backed by a dedicated **Plan editor** custom view for `*.plan.md` files (checklist + Mermaid in the plan body). `switch_mode` always requires explicit approval (including leaving plan), even with Yolo/auto-approve on.
- **Message actions**: copy any message, or **fork the chat** from each turn's final assistant reply into a new session/tab. On a user message that still has an in-memory checkpoint, **Revert** restores files touched from that turn onward, rewinds agent history, and puts the prompt back in the composer (native confirmation dialog; not available for replayed history).
- **Queue and steer**: follow-ups sent mid-turn land in a **Queued** panel where you can edit, remove, or **Send now**. **Steer now** injects the queue as guidance into the running turn instead of waiting for it to finish.
- **Attachments**: add files, folders, and images via the paperclip button, drag & drop, or paste from the clipboard. Right-click a file in the Explorer (or select text in an editor) for **Add to Hooman Chat** / **Add to New Hooman Chat** (and the selection-scoped variants) to send it straight into the panel. Attachments are filtered to modalities the active model supports — see [LLM metadata](/hooman/guides/configuration/models/#llm-metadata).
- **Sessions persist**: a **Sessions** overlay lists saved sessions grouped by day, searchable, with the ongoing one marked, click-to-open, per-session delete, and a New Chat action.
- **Composer controls** for session mode (Agent / Plan / Ask / Design), model, reasoning effort (off by default, applies only to the current session), and a separate **Yolo** toggle (auto-approve tool calls — not a mode), plus `/` slash-command autocomplete (`/compact`, `/init`, `/goal`, `/trust`). [Design mode](/hooman/guides/modes/design/) uses Simple Browser for `preview_design` and the same plan/Changes chrome for other modes.
- **Inline permission prompts**: the agent asks before running destructive tools; approve or reject right in the panel (Yolo auto-approves — except `switch_mode`, which always prompts). Destructive deletes and revert use VS Code's native confirmation dialogs.
- **Status bar item** showing the current model and mode, with a spinner while a turn runs and a quick menu for all session controls.
- **Token-usage footer** with real-time accumulated token counts for the in-flight turn plus the latest request's input / cached / output counts, a context-window gauge, and cumulative session cost — see [LLM metadata](/hooman/guides/configuration/models/#llm-metadata).
- **Model download strip**: when a local [llama.cpp](/hooman/guides/configuration/models/llama-cpp/) model downloads its weights on first use, a progress strip shows percent, size, speed, and ETA above the composer.
- **Native settings editors**: dedicated custom editors for `config.json` (providers, models, prompts, tools, compaction, and fields such as `topP` / modality metadata) and `mcp.json` (add/edit/remove servers with field-by-field forms), plus a **Skills** panel to search, install, refresh, and remove skills — all without leaving VS Code. `instructions.md` opens in VS Code's default Markdown editor. These read/write the same nearest project-local `.hooman/` overlay or `~/.hooman/` files the CLI uses.
- **First-run setup**: when `~/.hooman/config.json` is missing, the panel shows the same setup wizard as [`hooman setup`](/hooman/guides/cli/#hooman-setup) before chat starts.

## Quick start

1. Install the platform-specific extension from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=VPZ.hoomanjs-vscode).
2. Click the **Hooman icon in the activity bar**. If `~/.hooman/config.json` is missing, a **setup** wizard runs in the panel (same flow as [`hooman setup`](/hooman/guides/cli/#hooman-setup)). Choose an inference provider, then select **Skip web search** or configure search. After setup the panel starts the bundled CLI over ACP.
3. Setup defaults to local [llama.cpp](/hooman/guides/configuration/models/llama-cpp/) (Gemma 4 E2B / Qwen3.5 2B); on Apple Silicon you can choose [MLX](/hooman/guides/configuration/models/mlx/). Hosted providers are in the same wizard. Later changes: **Open Settings…** (gear), `npx hoomanjs config`, or `npx hoomanjs setup`.

   See [Configuration](/hooman/guides/configuration/) and [Models](/hooman/guides/configuration/models/) for the full schema.

## Commands

- **Hooman: New Chat** — start a fresh session (new tab) in the chat panel.
- **Hooman: Open Session…** — opens the Sessions overlay: saved sessions grouped by day, searchable, ongoing marked, click-to-open, per-session delete.
- **Hooman: Open settings…** — choose the configuration editor, MCP editor, instructions, skills manager or credential manager.
- **Hooman: Manage passwords and secrets** — search, add, edit, copy or delete [saved credentials](/hooman/guides/credentials/#manage-entries-in-vs-code). Under **Secrets**, use **Copy reference** to paste `${secret:service:name}` into a credential field in setup, configuration or MCP settings. **Copy secret** copies the actual value.
- **Add to Hooman Chat** / **Add to New Hooman Chat** — Explorer context-menu commands that send the selected file(s) into the current or a new chat tab.
- **Add Selection to Hooman Chat** / **Add Selection to New Hooman Chat** — editor context-menu commands (shown when text is selected) that send the selection into the current or a new chat tab.
- **Hooman: Show Output Channel** — opens the "Hooman" output channel with the agent's logs.
- **Hooman: Delete All Sessions** — deletes every persisted session after a confirmation prompt.

## Voice chat

In a local desktop window, enter `/voice test` to check the microphone. Click the mic between Attach and Send, wait for **Listening**, then speak a request. Speak again during a task to steer it. Switching chat tabs or hiding the panel stops listening.

Under **Models**, choose audio.cpp for on-device transcription or spoken replies. Setup selects Cohere Transcribe 2.0 Nano and Pocket TTS with Alba. The first `/voice test` downloads only the recognizer and runtime. `/voice on` also prepares the selected speech model and voice when playback is enabled. Watch the download progress in chat. Choose other [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or enter a local model path in Models.

Hooman follows [VS Code Workspace Trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust) for project hooks, MCP servers and [saved tool approvals](/hooman/guides/tools/#approvals). The project root must be inside a trusted workspace folder. Trusting a subfolder alone does not grant access to files in a parent repository. Use `/trust` to open VS Code’s trust settings. This leaves the shared CLI and Desktop trust setting unchanged.

Open **Models → Providers** to save credentials, base URLs and connection settings once. Choose **LLMs**, **Decisions**, **Transcription** or **Voice** to manage models independently. Choose **Add model**, enter a name, select a compatible provider and save. Use **Set default** to switch models. In the CLI, open a saved model and choose **Save and set default**. To delete a default, select another first. Removing the last decision model turns routing off.

Use **Models → Decisions → Enable voice decisions** to route confirmed transcripts. Turning routing off preserves the saved models. The top-level **Voice** settings control when to speak and which window details to share. Choose **Manage voice models** there to open **Models → Voice**. Restart voice to apply changes.

Under **Models → Voice**, OpenAI and Gemini offer **Speech transport**. **Auto** tries HTTP first and can switch to Realtime on the same connection. Select **Speech API** for HTTP only or **Realtime** for a live WebSocket session. Enter the exact model ID or deployment alias. **Stream speech audio** controls when playback starts. Restart voice after saving.

## Work in the editor

- **Sessions** — Use the arrow keys to focus neighboring tabs, then Enter to switch. Double-click a saved tab to rename it. Right-click for session actions. The Sessions overlay searches saved sessions. To find a phrase from a previous conversation, ask the [session history skill](/hooman/guides/skills/#hooman-session-history).
- **Composer** — Type `/` to see available commands and eligible [installed skills](/hooman/guides/skills/). In a model, mode or effort picker, use the arrow keys and Enter to select, or Escape to dismiss.
- **Plans** — Open a [plan file](/hooman/guides/tools/#plan-file-shape) to review its overview, Markdown and checklist. The checklist moves below the text in narrow editors. Choose a model when available, then **Build** to start implementation. The adjacent arrow offers **Edit markdown** and **Refresh view**.
- **Browser and desktop** — In Agent mode, describe the [website](/hooman/guides/browser/) or [app](/hooman/guides/computer/) and where to stop. The tools run on the host running Hooman. Enter secrets only in a verified destination or the native masked prompt.

## Extension settings

The Marketplace extension includes a matching CLI for its platform. Starting the bundled agent requires no separate CLI or Node installation. Optional features such as catalog installation can still need `npx`.

| Setting              | Default               | Purpose                                                                                             |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------------------- |
| `hooman.acp.command` | `""`                  | An empty string selects the bundled CLI. Set an executable to override it.                          |
| `hooman.acp.args`    | `["hoomanjs", "acp"]` | Arguments used only with a command override. A trailing `acp` is replaced for other CLI operations. |

The credential manager ignores workspace overrides. To test a local build, set both values in **User Settings**. Use a CLI that supports `passwd list --json`.

```json
{
  "hooman.acp.command": "node",
  "hooman.acp.args": ["/absolute/path/to/hooman/dist/cli.js", "acp"]
}
```

In a trusted workspace, save the MCP file and choose **Test connection** to list the server’s tools. For a local command, confirm before it starts. **Signed in** indicates saved OAuth credentials.

Type `/help` in chat to open keyboard shortcuts. Press Esc to return to the composer. Expand **Details** on a completed tool call to inspect its input and output.

Use the filter in long model menus and settings lists to find providers, models, MCP servers or installed skills. Approval cards show which calls **Always allow** would cover.

Everything else — providers, models, API keys, MCP servers, skills — is Hooman's own configuration under `~/.hooman/`, shared with the CLI.

## Troubleshooting

- **Nothing happens / the panel says the agent failed to start** — run **Hooman: Show Output Channel**. It logs the spawned process's stderr and connection activity.
- **First local prompt is slow** — Check the model download progress strip. Local models can download weights on first use.
- **Wrong or no model** — the agent uses your `~/.hooman/config.json`. Verify it works in a terminal with `npx hoomanjs exec "hello"`.

## Development

The extension lives in [`src/vscode/`](https://github.com/vaibhavpandeyvpz/hooman/tree/main/src/vscode) of the Hooman repository as a self-contained sub-package (its own `package.json` and dependencies, excluded from the root build).

From the repository root with Node.js 24, build the CLI before staging the extension runtime.

```bash
npm ci
npm run build
cd src/vscode
npm ci
npm run typecheck
npm run compile
npm run stage:cli
```

Open the repository root in VS Code and press **F5**. After CLI changes, rebuild the root and stage again. For release packaging, follow the platform-specific steps in the [release workflow](/hooman/development/#release-workflow).

Architecture in brief: one `hooman acp` process serves the panel for the extension's lifetime, with every chat session multiplexed over it as an ACP session. The extension implements the client-side ACP `fs/*` capabilities against VS Code's workspace APIs (so the agent sees dirty buffers and edits are undo-able) and `terminal/*` via child processes. The panel UI is a SolidJS + Tailwind webview bundled by Vite; the extension host is bundled by esbuild. See [`src/vscode/README.md`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/src/vscode/README.md) in the repository for the full breakdown.
