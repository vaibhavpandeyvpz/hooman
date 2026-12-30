<div align="center">
  <img src="https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/src/vscode/media/icon.png" alt="Hooman logo" width="96" />
  <h1>Hooman for VS Code</h1>
  <p>
    The full-stack <a href="https://github.com/vaibhavpandeyvpz/hooman">Hooman</a> agent — local-first, BYOK, Design mode — inside your editor.
  </p>
  <p>
    <img src="https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/docs/public/screenshots/agent-mode.png" alt="Hooman chat panel in VS Code" width="640" />
  </p>
</div>

Hooman adds a native chat panel to your activity bar, powered by the [Hooman CLI](https://www.npmjs.com/package/hoomanjs)'s Agent Client Protocol ([ACP](https://agentclientprotocol.com)) agent. Same open-source runtime as the terminal: Agent / Plan / Ask / Design modes, MCP, skills, approvals, and local llama.cpp / MLX — or bring your own keys and inference endpoints.

- Works in **stable VS Code, VS Code Insiders, and VS Code-compatible forks**.
- **No special subscription**, no proposed APIs, no gating of any kind.
- **Local-first & enterprise-friendly**: configuration, API keys, and sessions live in `~/.hooman`. No account, no telemetry. MIT licensed.

Use [credential references](https://vaibhavpandey.com/hooman/guides/credentials/#use-secrets-in-configuration) such as `${secret:openai:api-key}` to keep values in the OS credential store. Create the matching entry with `hooman secret create openai:api-key` or use **Copy reference** in VS Code. Use references for provider and search keys, AWS credentials, Hugging Face tokens, custom headers, MCP environment values and OAuth client credentials.

## Features

- **Passwords and secrets** — Open **Hooman: Manage passwords and secrets** from the Command Palette or the Hooman settings menu. Search, add, edit, copy and delete entries from the same stores as `hooman passwd` and `hooman secret`. Values go through a masked VS Code prompt. Copy places the value on your system clipboard. The manager uses the bundled CLI unless you override `hooman.acp.command` and its arguments in user settings. Workspace overrides are ignored for credentials.

- **Streaming chat** with full markdown rendering (including tables and live Mermaid diagrams) and collapsible thinking (with a "thought for Xs · ~N tokens" summary).
- **Multi-tab sessions**: work several chats side by side via a tab strip — open, switch, reorder, and close without losing an in-flight turn.
- **Tool-call cards** with live status — shell commands stream their output into the card as they run. Long-running commands can detach as **background terminals**; a strip above the composer lists them with status and a **Stop** control. Stopping a turn cancels pending permission prompts and marks unfinished tools as cancelled.
- **Review every edit**: files the agent writes appear in a pinned **Changes** panel. Click a file to open a native diff against its pre-edit baseline, then **Keep** or **Undo** each change (or all at once). Edits go through undo-able workspace edits, and the agent sees your unsaved buffers.
- **Plan checklist** pinned above the transcript, updated live as the agent works through it, with a dedicated plan editor for `*.plan.md` files. `switch_mode` always requires explicit approval (including leaving plan), even with Yolo on.
- **Message actions**: copy any message, or **fork the chat** from each turn's final assistant reply. On a user message with an in-memory checkpoint, **Revert** restores files from that turn onward, rewinds agent history, and puts the prompt back in the composer.
- **Queue and steer**: follow-ups sent mid-turn don't interrupt — they land in a **Queued** panel where you can edit, remove, or **Send now**. **Steer now** injects the queue as guidance into the running turn instead of waiting for it to finish.
- **Attachments**: add files, folders, and images via the paperclip button, drag & drop (from the OS or the Explorer), or paste from the clipboard. Explorer and selection context-menu commands send files or selected text straight into the panel.
- **Sessions persist**: the history button in the panel's title bar opens a **Sessions** overlay — saved sessions grouped by day (Today / Yesterday / …) with search, the ongoing one marked (spinner while a turn runs), click-to-open, per-session delete, and a New Chat action.
- **Composer controls** for session mode (Agent / Plan / Ask / Design), model, reasoning effort (off by default, applies only to the current session), and a separate **Yolo** toggle (auto-approve tool calls), plus `/` slash-command autocomplete (`/compact`, `/init`, `/goal`, `/trust`). Design mode previews HTML via Simple Browser.
- **Inline permission prompts**: the agent asks before running destructive tools; approve or reject right in the panel (Yolo auto-approves — except `switch_mode`, which always prompts).
- **Background notifications**: when the VS Code window is unfocused, Hooman sends a desktop notification for questions, approvals, and completed turns. Alerts never include chat content. On macOS 13+, Alerter notifications use the Hooman icon and offer **Show**, **Review approval**, or **Answer in Hooman** to bring VS Code to the front. Hooman downloads and caches the verified helper in the background; if it is unavailable, alerts are informational. Allow notifications from the sender shown in System Settings → Notifications. Linux requires `notify-send` and a notification service that displays icons. The local CLI sends these alerts; remote windows keep their existing in-editor prompts.
- **Status bar item** showing the current model and mode, with a spinner while a turn runs and a quick menu for all session controls.
- **Token-usage footer** with the latest request's input / cached / output token counts, plus a context-window gauge and cumulative session cost when the agent can resolve the model's metadata (from the LLM config's `metadata` block or the models.dev catalog).
- **Model download strip**: when a local llama.cpp model downloads its GGUF weights on first use, a progress strip above the composer shows percent, size, speed, and ETA.
- **Native settings editors** for `config.json` and `mcp.json`, plus a **Skills** panel; `instructions.md` opens in the default Markdown editor.
- **First-run setup**: when `~/.hooman/config.json` is missing, the panel runs the same setup wizard as `hooman setup` before chat starts.

## Quick start

1. Install [Node.js](https://nodejs.org) `>= 24` (`npx` ships with it — that's all the extension needs).
2. Install this extension.
3. Click the **Hooman icon in the activity bar**. If `~/.hooman/config.json` is missing, a **setup** wizard runs in the panel (same flow as `hooman setup`). Choose an inference provider, then select **Skip web search** or configure search. After that, chat opens and the extension launches the agent via `npx hoomanjs acp` (CLI downloaded on first use — no separate install).
4. Setup defaults to local [llama.cpp](https://github.com/ggml-org/llama.cpp) (plus [MLX](https://github.com/vaibhavpandeyvpz/mlex) on Apple Silicon if you choose it) — no server or API key needed. Setup enables llama.cpp prompt caching with `"promptCache": true` in provider options. Leave the field blank or set it to `false` to disable caching in memory and on disk. MLX setup enables in-memory prompt caching. Under the MLX provider, set a byte limit or opt in to unencrypted text snapshots for session restarts. Hosted providers are in the same wizard. Later: **Open Settings…** (gear), `npx hoomanjs config`, or `npx hoomanjs setup`.

   See the [Hooman configuration docs](https://vaibhavpandey.com/hooman/guides/configuration/) for the full schema, supported providers, and MCP server setup.

## Voice

Run **Hooman: Open settings…** and choose **Open Hooman configuration**. Under **Voice → Transcription models**, use **Add a model** to select audio.cpp, Google Cloud Speech, Gemini Live, OpenAI, Deepgram, Amazon Nova Sonic via Bedrock or LiteLLM. New models become the default. **Save changes** preserves the current default when editing. Use **Set default** to switch. Save the configuration and run `/voice test` to check one utterance without starting a task. Setup configures audio.cpp with Cohere Transcribe 2.0 Nano for transcription and Pocket TTS with Alba for spoken replies. The CLI and VS Code show download progress when you first use voice. Choose other [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or enter a local model path in Voice settings. The test downloads only the recognizer and runtime. Cloud models send speech to their configured service. For a saved LiteLLM provider, select its name under **Add a model**, enter the deployment alias and transport, and choose **Save and use**. Hooman stores the model in `transcriptions` alongside `llms` and reuses the provider’s URL and key.

Under **Voice decisions**, select a saved provider and model to enable routing. Under **Spoken replies**, choose when to speak, then select an engine and adjust its supported options. `voice.tts.streaming` defaults to `true` and controls when streamed audio starts playing. Native speech uses the system voice by default. ElevenLabs reads the `elevenlabs:api-key` Hooman secret. Save the document and restart voice. Use `/voice on` and ask for a short reply to check playback.

Under **Spoken replies**, OpenAI, LiteLLM and Gemini offer **Speech transport**. **Auto** tries HTTP first and can switch to Realtime on the same connection. Select **Speech API** for HTTP only or **Realtime** for a live WebSocket session. Enter the exact model ID or deployment alias. **Stream speech audio** controls when playback starts. Restart voice after saving.

For Gemini chat and Live transcription, add a Google provider with a Vertex AI project ID and `adc` authentication after running `gcloud auth application-default login`. For the Gemini Developer API, enter `${secret:gemini:api-key}` in **API key**.

For Deepgram or direct OpenAI, enter `${secret:deepgram:api-key}` or `${secret:openai:api-key}` in **API key**. For Nova 2.5 Sonic, select a saved Bedrock provider. Only the user transcript goes into the current chat.

For Local, choose a model or custom folder, language, device and CPU thread count. The display name follows the selected model until you give it a custom name. CPU works on macOS, Windows and Linux. On Windows or Linux x64 with an NVIDIA driver, **NVIDIA CUDA** downloads the verified runtime on first use (about 2 GB). Linux needs tar and bzip2 for models and unzip for CUDA. **Auto** uses an installed GPU runtime or CPU. The CLI reports the device beside **Listening**.

Click the mic between Attach and Send or enter `/voice`. Wait for **Listening**. Speak to start a task or correct an active turn. Click the mic again to stop listening. Enable Voice decisions to send confirmed transcripts to a saved decision provider for quick actions and voice controls. Switching chat tabs or hiding the view also stops listening. The local ACP CLI owns capture. Remote windows and older CLIs without voice support cannot activate it.

Spoken replies, foreground details and screenshots are on by default while listening. Open **Voice → Window sharing** to manage app details, control labels and screenshots. To keep window titles and images out of chat, disable foreground and screenshot sharing before starting voice. Restart voice after changing settings.

- **Spoken replies** uses Pocket TTS with Alba by default. Native uses Windows SAPI, macOS `say`, or Linux `espeak-ng` or `espeak`. Under **Spoken replies**, enable playback to configure the voice, speed and supported streaming options or choose OpenAI, LiteLLM, Google Cloud, Gemini or ElevenLabs. Cloud providers receive the spoken text. Choose **Off**, **Final replies only** (default), or **Progress and final replies**. Set `voice.readback` to `false` for silence. With readback on, set `voice.speechMode` to `"progress"` for brief updates during voice tasks or `"final"` for final replies only. Restart voice after saving. Speak to interrupt playback. Headphones help reduce echo and keep replies private.
- **Share foreground window details** (`voice.foreground`) lets a voice decision identify the active window. For other voice requests the app and title can go to your chat model and enter chat history. Hooman skips missing, stale or changing observations. This option alone captures no images.
- **Share screenshots** (`voice.screenshot`) continuously samples the focused window and keeps a recent image in memory while listening. Try “What does my note say?” or “Which choices are on this page?” Use a chat model with image input enabled. The CLI captures the focused window on its own machine. It skips stale frames and detected window changes, and never waits for a screenshot to submit speech. If capture is unavailable the request stays text-only.

With screen context on, a voice decision can compare the focused window with the last full reference frame locally. A visible change alone cannot confirm an action succeeded. Hooman reuses a full frame in the model request when available and adds up to two cropped updates for small edits. It falls back to a full image for broader changes or a missing reference.

Voice decisions can cancel work, stop listening or request a single foreground action through the `computer` tool. Supported browsers accept navigation, scrolling, tab, zoom and Find shortcuts. The regular `browser` tool stays available to the agent. Tool visibility and approvals still apply.

Enable **Share control labels for named clicks** (`voice.controls`, off by default) together with foreground sharing and a decision provider. While idle in Agent mode, Hooman reads the focused app’s accessibility tree during speech. It sends up to 32 control labels and roles with the confirmed transcript in the same decision request. Labels may contain private text, even with screenshots off. Hooman skips duplicate labels, rechecks the window and selected control before clicking and uses no fuzzy text matching. Ambiguous or unavailable choices go to chat.

**Privacy** — With screen context on, each spoken request or correction can add a full JPEG to saved chat history. Earlier images may travel with later chat history. The transcription service receives no images. Window titles and images may expose private information even with title filtering. Stop voice before switching to sensitive material. Typed messages, voice controls and `/voice test` do not attach a fresh screenshot.

Stopping voice closes the microphone. Hooman can keep the local recognizer loaded for up to 90 seconds for faster restarts.

## Commands

- **Hooman: New Chat** — start a fresh session (new tab) in the chat panel.
- **Hooman: Open Session…** — opens the Sessions overlay in the chat panel: saved sessions grouped by day, searchable, with the ongoing one marked (spinner while busy), click-to-open, and per-session delete.
- **Hooman: Open Settings…** — opens the native Configuration editor for `config.json`, scaffolding it first if needed.
- **Add to Hooman Chat** / **Add to New Hooman Chat** — Explorer context-menu commands that send the selected file(s) into the current or a new chat tab.
- **Add Selection to Hooman Chat** / **Add Selection to New Hooman Chat** — editor context-menu commands (shown when text is selected) that send the selection into the current or a new chat tab.
- **Hooman: Show Output Channel** — opens the "Hooman" output channel with the agent's logs.
- **Hooman: Delete All Sessions** — deletes every persisted session after a confirmation prompt.

## Extension settings

The Marketplace installs a platform-specific VSIX containing a version-matched Hooman CLI, so the agent starts without downloading a runtime or requiring Node on `PATH`. To use a globally installed binary or a local build instead, set these overrides:

| Setting              | Default               | Purpose                                      |
| -------------------- | --------------------- | -------------------------------------------- |
| `hooman.acp.command` | `""` (bundled CLI)    | Optional executable override for the agent.  |
| `hooman.acp.args`    | `["hoomanjs", "acp"]` | Arguments used only with a command override. |

Example using a globally installed or locally built CLI:

```json
{
  "hooman.acp.command": "node",
  "hooman.acp.args": ["/absolute/path/to/hooman/dist/cli.js", "acp"]
}
```

Everything else — providers, models, API keys, MCP servers, skills — is Hooman's own configuration under `~/.hooman/`, shared with the CLI.

## Troubleshooting

- **Nothing happens / the panel says the agent failed to start**: run **Hooman: Show Output Channel**. It logs the spawned process's stderr and connection activity — check here first.
- **Bundled CLI is missing**: reinstall the Marketplace extension, or set `hooman.acp.command` and `hooman.acp.args` to a local CLI while developing.
- **Wrong or no model**: the agent uses your `~/.hooman/config.json`. Verify the same configuration with the standalone Hooman CLI.

## Development

The extension lives in [`src/vscode/`](https://github.com/vaibhavpandeyvpz/hooman/tree/main/src/vscode) of the Hooman repository as a self-contained sub-package (its own `package.json` and dependencies, excluded from the root build).

```bash
cd src/vscode
npm install
npm run compile    # typecheck + esbuild (extension host) + vite build (webview)
npm run watch      # rebuild all three on save
npm run stage:cli  # copy the built root CLI + installed runtime dependencies
npm run package    # package the extension after staging; CI adds --target <platform>
```

To debug the bundled default, build the root package, run `npm run stage:cli` in `src/vscode/`, then open the repository root in VS Code and press **F5**. Alternatively, set `hooman.acp.command` and `hooman.acp.args` in the Extension Development Host to launch a local CLI directly. The root [`.vscode/launch.json`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/.vscode/launch.json) and [`.vscode/tasks.json`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/.vscode/tasks.json) point at `src/vscode`, so there is no need to open it as a separate workspace.

Architecture in brief: one `hooman acp` process serves the panel for the extension's lifetime, with every chat session multiplexed over it as an ACP session. The extension implements the client-side ACP `fs/*` capabilities against VS Code's workspace APIs (so the agent sees dirty buffers and edits are undo-able) and `terminal/*` via child processes (for byte-accurate output). The panel UI is a SolidJS + Tailwind webview bundled by Vite; the extension host is bundled by esbuild. See the [full VS Code guide](https://vaibhavpandey.com/hooman/guides/vscode/) and [`AGENTS.md`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/AGENTS.md) for the breakdown.

## License

[MIT](https://github.com/vaibhavpandeyvpz/hooman/blob/main/LICENSE) © [Vaibhav Pandey](https://vaibhavpandey.com)
