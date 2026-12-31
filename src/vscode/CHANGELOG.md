# Changelog

All notable changes to the Hooman VS Code extension are documented in this file.

## [1.80.0]

- **Side chat** — Use `/side` in CLI chat, VS Code or Desktop to ask a question while the main conversation continues. Both chats share the workspace. Review what you want to send back to the main chat.
- **Prompt suggestions** — Press Tab to accept a suggested follow-up, edit it if needed and press Enter to send. Choose **Off**, **Simple** (default) or **Full prompt** in General settings. Both enabled modes use the active model.
- **Tool calls** — Fixed dropped or mixed-up tool calls when a model streams several calls in one response.
- **Linux Desktop** — AppImages now include update information and matching `.zsync` files for x86_64 and aarch64. The downloads page also links to package manager instructions for Linux, macOS and Windows.

## [1.79.0]

- **Background subagents** — Hooman can keep working while read-only specialists run in the background. Open a specialist in VS Code or Desktop, or use `/agents` in CLI chat, to follow its transcript or stop it independently.
- **Live goals** — Set or replace a goal during a turn. Queue `/goal <outcome>` and choose **Steer now** in VS Code or Desktop. In CLI chat, press Enter again with an empty prompt.
- **Project approvals** — **Always allow** now saves rules in the trusted project's `.hooman/allowlist.json`. Global rules no longer apply. Review the project before trusting it and approve tools again as needed. VS Code uses Workspace Trust.
- **Plugin credentials** — Plugin MCP servers can use Hooman secret references in environment variables, HTTP headers and OAuth client credentials.
- **ACP** — Editors that support terminal authentication can launch the existing setup wizard with `hooman acp --setup` and reconnect after configuration.

## [1.78.0]

- **VS Code and Desktop** — Cancelling an Ollama request now stops it even while the model is preparing its first response. Other requests can continue.
- **Agent SDK** — Use `exec()` for one prompt or `create()` for a conversation. Both are available from `hoomanjs/sdk` and `hoomanjs`. The [SDK guide](https://vaibhavpandey.com/hooman/guides/sdk/) covers streaming, approvals, custom tools, MCP servers, plugins and skills.
- **Project settings** — SDK sessions load instructions, design guidance and configuration from the project selected with `cwd`.
- **CLI** — `hooman exec` now runs through the public SDK, including goal retries and session resumption.

## [1.77.1]

- **VS Code** — Updated the quick start to walk through running a local model, adding a selection to chat and reviewing edits. The extension includes the CLI and uses VS Code’s runtime.
- **Desktop** — Fixed inconsistent left margins across tool cards, the Changes panel, token counts and the message composer.
- **Getting started** — Added direct desktop downloads and clearer instructions for coding with local models without an API key.

## [1.77.0]

### Before upgrading

- **MCP** — Add `"$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json"` to each `mcp.json`. Set each server’s `type` to `stdio`, `streamable-http` or `sse` and move OAuth settings to `extensions["com.vaibhavpandey.hooman"].oauth`. See the [MCP examples](https://vaibhavpandey.com/hooman/guides/mcp/).
- **Hooks** — Replace `version: 1` with `"$schema": "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json"` and group handlers in arrays by event. Update scripts for the [new event payloads](https://vaibhavpandey.com/hooman/guides/configuration/hooks/#updating-older-hooks). Return `deny` to block a tool and leave stdout empty to proceed.
- **Project trust** — Review project hooks and MCP servers before enabling them. Use Workspace Trust in VS Code, `/trust` in Desktop or terminal chat, or `hooman project trust` in the CLI. Start a new session or restart the daemon. The old `trustedProjects` list in `hooks.json` no longer grants access.
- **Voice gateways** — For OpenAI-compatible endpoints, save the base URL and credentials under **Models → Providers → OpenAI**. Select that connection in **Transcription** or **Voice** and check the model ID and transport.

### What’s new

- Save provider credentials once and manage separate defaults for LLMs, decisions, transcription and voice in the CLI, VS Code and Desktop. TypeSafe is available for decisions, Deepgram for transcription and ElevenLabs for voice. Voice settings link directly to **Models → Voice**.
- Install [Agent Plugins](https://vaibhavpandey.com/hooman/guides/plugins/) with skills, MCP servers, hooks and read-only subagents. Use `hooman plugin` to manage installations or `/plugins` to list them in chat.
- Use `/goal` in chat or `--goal` on the command line to have an LLM review task results and request another attempt. Choose a judge under **Models → LLMs**.
- Retrieve archived tool output in forked sessions and subagents. Desktop also remembers when you decline project trust.

## [1.76.0]

- Hooman Desktop now opens live design previews beside the chat. Use the globe to browse a site or local development server, or expand the preview to fill the workspace.
- Open a terminal in the active Desktop project with Ctrl + backtick (Command + backtick on macOS). Switch between shells, search scrollback and hide the panel while commands run.
- Custom ACP clients must handle `open_in_browser` instead of `_hoomanjs/browser/open`. If the client cannot open a design preview, Hooman reports the error without launching the system browser.

## [1.75.1]

- Fixed chat tabs cutting off the bottoms of letters such as “g” and “y” in VS Code and desktop.
- Fixed a Windows taskbar conflict that could show Electron’s icon for an installed copy of Hooman after running a development build.

## [1.75.0]

- The VS Code extension, desktop app and platform CLI archives now share a bundled runtime with fewer files to extract.
- Scrolling past the last message in a long chat keeps the tabs and message box in place in VS Code and desktop.
- Restored the Hooman icon for desktop windows and the Windows installer.

## [1.74.0]

- Hooman is now available as a standalone desktop app for Windows, macOS and Linux. It shares chat, settings, skills, MCP servers and the vault with the VS Code extension.
- Search chat messages, jump between prompts and copy code or tool output from the conversation.
- Leaving an unused chat now closes its tab and removes the empty session from history.
- Chat follows new prompts, questions and completed turns. Scrolling up while a reply streams keeps your reading position.
- Azure OpenAI deployments with custom names now receive the selected reasoning effort and can return reasoning summaries.

## [1.73.3]

- Fixed an MLX issue where successive tool calls could overwrite the same card in chat. Each call now keeps its own status and result.

## [1.73.2]

- Fixed a first-message failure on MLX where chat and session titles could start downloading the same model. Both now share one model load. Titles run with reasoning off and leave the chat prompt cache untouched.
- Concurrent Hooman sessions now coordinate Hugging Face cache writes for MLX, llama.cpp and audio.cpp. This prevents errors when two downloads try to rename the same `.incomplete` file.

## [1.73.1]

- With `promptCache` enabled, llama.cpp can reuse long user prompts on hybrid models such as Qwen3.5 even when session instructions change between turns.
- Hooman stops a tool call after two identical failures in a row. Shell errors now explain how to run a new command or find a valid background job ID.
- Fixed tool call ID collisions in llama.cpp and Ollama. llama.cpp also preserves the order of sequential tool results and handles optional arguments in nested shell commands.

## [1.73.0]

- Local voice now uses audio.cpp. Setup selects Cohere Transcribe 2.0 Nano and Pocket TTS with Alba. Choose another supported checkpoint or voice in settings. The chat panel shows download progress on first use.
- **Configuration change** — Replace `local` transcription entries with `audio-cpp` and select a model. Reasoning effort now starts off in each session. Remove saved reasoning settings from provider configuration. Title generation disables optional reasoning across providers.
- If CUDA cannot reserve virtual address space, voice retries once in a fresh process. With `best`, the affected model can switch to CPU. Hooman recovers unconfirmed speech without repeating audio that has already started playing.
- Local llama.cpp setup uses the standard Qwen3.5 2B GGUF and a 128K context. Windows detects CUDA 13 runtimes. If the configured context does not fit, Hooman tries the runtime estimate once.
- llama.cpp can reuse prompt prefixes and restore session state. Setup enables `promptCache`. Existing configurations must set it to `true` to opt in. Idle contexts can be released under memory pressure.
- MLX supports cancellation, cache memory limits and optional text snapshots across restarts.
- Each user turn supplies the current local time while the system prompt stays stable for caching.

## [1.72.1]

- Long voice requests are transcribed in segments and sent together after you pause. If a segment still fails after a retry, Hooman reports the problem and holds back the incomplete request.
- RNNoise and acoustic echo cancellation help keep background noise and speaker playback from triggering transcription or interrupting spoken replies.
- Live captions stay in a compact voice bar. Spoken progress updates and final replies play more reliably.
- Reopened conversations, session previews and search results show your words and attachment labels without internal voice, steering or command instructions.

## [1.72.0]

- Choose Auto, Speech API or Realtime for spoken replies with OpenAI and Gemini. Auto tries the Speech API first and switches to Realtime only if the endpoint rejects the route before sending audio.
- Control playback streaming independently of transport. Realtime uses speaking instructions for pace. Switching to Realtime keeps the model and voice and clears numeric speed.
- See the selected speech transport during playback and distinguish live captions from file uploads in OpenAI transcription settings.

## [1.71.1]

- Choose local or hosted transcription, optional voice decisions and speech output independently. Start with just a language model and use local transcription and system speech by default.
- Route multilingual voice commands through an optional decision model. Enable named controls to click a unique button, link or tab in the foreground app. Legacy shortcut phrases no longer trigger actions.
- Hear final replies or progress updates and final replies. Speak to interrupt playback. Choose a system voice, OpenAI, Google Cloud, Gemini or ElevenLabs, with streaming enabled by default where supported.
- Improve startup for cold speech decoders and reduce the size of x64 extension packages.

## [1.71.0]

- Start voice chat with the microphone or `/voice`, test transcription with `/voice test`, and steer a running turn. Multilingual Zipformer runs locally by default.
- The microphone stays off until you start it. Voice mode defaults to reading short replies aloud and sharing foreground window context and screenshots with compatible models. Adjust `readback`, `foreground` and `screenshot` in Models.
- Use `${secret:service:name}` vault references in credential fields across Hooman and MCP settings. Test MCP connections separately from OAuth sign-in.
- Filter models, providers, servers and skills. Browse installed skills offline and load catalog descriptions on demand.
- Open `/help` for keyboard shortcuts, expand completed tool calls, and review the scope of persistent approvals. Retry failed session startup directly from chat.
- Improve terminal navigation, progress for long-running commands and daemon session details.

## [1.70.0]

- Open **Hooman: Manage passwords and secrets** to search, add, update, copy and delete entries shared with the CLI. Values stay out of the webview, and new values use a masked VS Code prompt.
- Navigate chat tabs, provider choices and model pickers with the keyboard. Settings and chat controls now fit narrower sidebars.
- Review plans with a single overview and a responsive checklist that moves below the document in split editors.
- Add `hooman passwd list --json` for login metadata and switch the bundled CLI to the renamed `credicrypt` dependency.

## [1.69.0]

- Add the `browser` tool for batched actions, Chrome profile selection and session reuse. Visible sessions show cursor and field highlights, plus a native Hooman tab group in extension-enabled Chromium.
- Add the `computer` tool for batched desktop actions with a visible cursor on supported platforms. Sessions start with tracing off and work with `fill_credential`.
- Reduce the Linux x64 extension size by excluding binaries for other platforms. Use precompiled Lucide icons to speed up webview builds.

## [1.68.1]

- Add encrypted local password management with `hooman passwd`, plus credential search and fill tools for saved passwords and OS vault secrets.
- Save masked `ask_user` answers directly to the OS credential vault using `secret_name`; the tool now returns a qualified secret reference instead of a temporary file path.
- Change qualified secret references from `service--name` to `service:name`; update existing references and `ask_user` integrations accordingly.

## [1.68.0]

- Replace built-in browser and desktop MCP integrations with Agent Browser and Agent Desktop CLI workflows, and remove their former configuration settings. Existing MCP-based browser and desktop workflows must migrate.
- Add private, fill-only browser and desktop credential entry, with Agent Browser Auth Vault sign-in guidance.
- Fix OpenAI Responses handling to recover final reply text and report empty responses.

## [1.67.2]

- Verify inferred absolute file references exist before making them clickable.

## [1.67.1]

- On macOS 13+, desktop notifications now include actions to show Hooman, review approvals, or answer in Hooman. The pinned, verified Alerter helper is cached on first eligible alert, with an informational fallback if it is unavailable.
- Verify inferred relative file references before making them clickable, and limit inline tool-card locations to three with an option to expand the rest.

## [1.67.0]

- Add configurable Strands lifecycle command hooks, including trusted-project overlays and before-tool-call blocking.
- Add desktop notifications for questions, approvals, and completed turns in the CLI and VS Code.
- Add VS Code session actions and clickable file references in chat, plan, and tool content.
- Preserve chat snapshots during active turns and recover interrupted tool histories; improve memory search matching and prevent routine work from triggering Plan mode.

## [1.66.0]

- Add a built-in computer-use skill for browser and desktop tasks.

## [1.65.0]

- Search earlier sessions by title or message text to find relevant conversation history.
- Allow `grep` and `web_search` to run as background tasks.
- Show countdowns for unanswered prompts in VS Code and the interactive CLI. Mode switches expire after 15 seconds, permission requests after 30 seconds, and questions after 60 seconds.
- Preserve attachments in queued ACP messages and show audio attachments in VS Code. Restore compatibility with channel approval responses.
- Resolve relative Markdown links from their source in VS Code, prevent ripgrep from waiting on unused input, and preserve foreground shell output lines for later retrieval.

## [1.64.0]

- Add masked credential input to `ask_user` in VS Code and the interactive CLI. The tool returns a temporary file path instead of putting the secret in the conversation.
- Keep `hooman exec` in the mode selected at startup. Use `--mode` to choose it; mid-run switching is no longer available, even with `--yolo`.
- Hide injected prompt context in restored ACP chat history and omit built-in skills from slash-command pickers.
- Identify Hooman in MCP client handshakes.

## [1.63.3]

- Fix the Windows release build by listing VSIX contents with a Node script (`scripts/list-vsix.mjs`, using `yauzl`) instead of `unzip`, which is missing from the current `windows-latest` runner image. This unblocks the 1.63.2 Marketplace and GitHub releases.

## [1.63.2]

- Fix MCP server authentication from the VS Code settings editor for project-scoped servers by running `hooman mcp auth` from the directory that contains the edited `mcp.json`, so the CLI discovers the same configuration.
- Make the MCP authentication progress notification cancellable and report CLI failures as an error message instead of an unhandled rejection.

## [1.63.1]

- Fix VSIX packaging by pinning `@types/vscode` to `^1.110.0` to match `engines.vscode`; the 1.63.0 dependency update raised the typings above the supported engine range, which made `vsce package` fail and blocked the 1.63.0 Marketplace and GitHub releases.

## [1.63.0]

- Expose installed skills as slash commands in the chat, so they can be invoked directly from the prompt.
- Keep the highlighted slash command scrolled into view when navigating long command lists with the arrow keys.
- Update dependencies, including the Agent Client Protocol SDK and Vite.

## [1.62.1]

- Fix OAuth URL handling on Windows by quoting the URL passed to `cmd /c start` and using `windowsVerbatimArguments`, preventing query-string `&` characters from being interpreted as command separators and truncating the authorization URL.

## [1.62.0]

- Add a multi-architecture Docker image for Hooman with Node.js, npm, Bun, uv/uvx, Go, native build tools, and Playwright Chromium.
- Publish Docker images to GHCR from `main` and version tags, including `edge`, semver, SHA, provenance, and SBOM metadata.
- Run the container as a dedicated non-root `hooman` user with persistent configuration and workspace volumes; `hooman chat` is the default command.
- Add Docker usage guidance covering setup, mounts, host networking, MCP runtimes, daemon operation, image tags, and local builds.

## [1.61.0]

- Package a version-matched Hooman CLI directly in platform-specific Marketplace VSIX files for macOS, Linux, and Windows, eliminating the post-install runtime download.
- Use the bundled CLI by default while preserving `hooman.acp.command` and `hooman.acp.args` as explicit local/development overrides.
- Record synthetic mode-switch tool exchanges in conversation history when the user changes session mode from the CLI or ACP client, keeping the model aware of the transition.

## [1.60.0]

- Add an interactive CLI dashboard for `hooman daemon` so the multi-plexed daemon shows live session status, the active lane, log drawers, and footer hints directly in the terminal.
- Render the dashboard from a new reactive store (`src/daemon/dashboard/store.ts`) that mirrors session-registry events (slot waiting, idle, disposed) and pool stats.
- Auto-enable the dashboard on interactive terminals and add `--no-dashboard` to fall back to plain logs for piped or redirected output.
- Route daemon diagnostics through the dashboard drawer in dashboard mode so raw stderr writes no longer garble the Ink frame.
- Refresh daemon-related docs and skills to cover the dashboard and `hooman-channels` workflow.

## [1.59.0]

- Introduce a multi-plexed, ACP-powered daemon mode that hosts concurrent agent sessions behind a single process.
- Add an ACP client for the daemon (`src/daemon/acp-client.ts`) so the daemon can spawn and manage per-session ACP agents over stdio.
- Add an MCP HTTP proxy server (`src/daemon/mcproxy/`) that exposes daemon-managed sessions as a streamable HTTP MCP endpoint.
- Add a session registry and session store (`src/daemon/session-registry.ts`, `src/daemon/session-store.ts`) for tracking, resuming, and persisting daemon-hosted sessions.
- Add attachment handling (`src/daemon/attachments.ts`) for files referenced by daemon sessions.
- Update the daemon CLI command (`hooman daemon`) to start the ACP-backed, multi-session server and accept origin and session options.
- Extend ACP meta types and approvals for daemon origin attribution and permission flow.

## [1.58.1]

- Fix diff rendering so line numbers appear in a single column instead of duplicated old/new columns.
- Correct the `edit_multiple_files` documentation to list `insert` among its supported operations.

## [1.58.0]

- Show line numbers in chat diffs and surface diffs for multiple filesystem edits.
- Preserve composer state per session tab and prevent queued items from disappearing while switching or continuing sessions.
- Improve filesystem edit handling, tool-result rendering, ACP updates, and guidance for long-horizon tasks.

## [1.57.1]

- Fix the `edit_file` tool schema so its supported operation modes are described correctly.
- Align filesystem tool documentation with the current editing API and remove stale `write_file` references.
- Improve npm lockfile reproducibility and CI/CD installation and packaging behavior.

## [1.57.0]

- Add text-based `edit_file` replacement mode with tolerant matching, optional replace-all behavior, and sequential multi-edit application.
- Improve line-edit boundary handling and file excerpt reporting for empty or end-of-file ranges.
- Improve VS Code change tracking and ACP launch behavior, including removal of external `npx`/`bunx` execution and clearer diff statistics.
- Refresh the documentation surface and Product Hunt promotion.

## [1.56.0]

- Introduce a shared filesystem backend architecture with local and remote backends, richer text-file access, and structured multi-file editing operations.
- Add ACP support for remote filesystem reads and writes so VS Code sessions can use the client's filesystem capabilities through the new backend.
- Report subagent token usage and costs through ACP session updates, and improve approval and session-mode handling around fresh plans.
- Refresh filesystem tool locations and tool-kind metadata to match the new editing surface.

## [1.55.3]

- Resolve model output limits from `models.dev` when `maxTokens` is not explicitly configured.
- Show stopping feedback while cancelling a turn and prevent duplicate cancellation requests.
- Fix slash-command visibility and session creation ordering so commands and early session updates are not lost.

## [1.55.2]

- Fix spawning the Hooman ACP process on Windows: `resolveHoomanLaunch` now returns a `shell` flag (enabled on Windows for `npx`/`bunx` runners) and the ACP client passes it to `spawn`, so the `.cmd` shims resolve correctly and the agent starts (#37).

## [1.55.1]

- Fix a name collision in the VS Code Marketplace by changing the extension `displayName` from "Hooman" to "Hooman for VS Code".

## [1.55.0]

- Introduce **Design mode** for producing HTML artifacts: a new `design` session mode, a built-in `hooman-design` skill, and a complete design workflow (brand discovery → template/theme selection → build → preview → visual QA → export) that writes prototypes, decks, dashboards, and other layouts under `.hooman/design/<slug>/index.html`.
- Export design artifacts to multiple delivery formats: PDF, PowerPoint-ready `.pptx`, Figma-ready `.fig`, and Sketch-ready `.sketch`, plus screenshot-backed deck exports, using Playwright-based rendering and dedicated export utilities.
- Add a local **preview server** and **browser tool** so the agent can render, screenshot, and inspect HTML artifacts during design work, with a shared browser backend wired through both the CLI and ACP.
- Launch a guided **first-run onboarding** experience: the new `hooman setup` Ink wizard walks users through provider/model selection and writes an initial `~/.hooman/config.json`, backed by `onboarding-config` helpers and a new VS Code onboarding view.
- Extend CLI bootstrap options: `--model` selects a configured named LLM, `--effort` sets reasoning effort per provider, and `--continue` resumes the latest session in the current project.
- Add a `switch_mode` tool so the agent can move between session modes (agent, ask, plan, design) mid-conversation.
- Refresh the VS Code chat webview with an **Onboarding** view, new provider logos, and updated chrome that matches the shared brand tokens.
- Rename agent prompts for clarity (`code-review`, `quality-analyst`) and add a `design-review` agent for the design-mode QA step.
- Update the docs site with new mode guides (agent, ask, plan, design), a design-mode guide, refreshed hero/screenshots, and new install scripts (`install.sh` / `install.ps1`).
- Add new dependencies for design/export workflows: `playwright`, `pptxgenjs`, `pdf-lib`, `openfig-core`, `@sketch-hq/sketch-file-format-ts`, `cheerio`, `fflate`, `serve-handler`, and `zstd-codec`.

## [1.47.0]

- Run shell commands in the background: the `shell` tool now spawns long-running jobs through a new `ShellJobManager` (with `SHELL_OUTPUT_TOOL_NAME` / `SHELL_STOP_TOOL_NAME` companions), so the agent can keep working while a process is still producing output, peek at partial output, cancel a job, and resume from where it left off instead of waiting synchronously. The old `src/core/tools/shell.ts` path has moved to `src/core/shell/` and the public types (`ShellJobEvent`, `ShellJobInfo`, `ShellJobOutputSnapshot`, `ShellJobStatus`, `TerminalSpawnResult`) are re-exported from `hoomanjs`. The chat UI now shows a dedicated **Background jobs** panel, and the VS Code webview gets a complementary **Background jobs** bar in the tab strip that lists live jobs across the active session.
- Auto-scroll the chat transcript to the latest turn when new content arrives, so streaming responses, tool events, and background-job updates stay in view without manual scrolling.
- Revert the chat to an earlier in-memory prompt or checkpoint: ACP and the VS Code webview store per-message boundaries (`turn-boundaries`), the new edit-tracker hooks into pending file edits, and a **Restore to here** action on each user message rewinds the session state in place without touching disk.
- Show fork and copy actions on every final assistant response in a chat (not just the most recent), so older turns can be reused or branched from.
- Handle permission and tool cancellation per the ACP spec: the VS Code composer and status strip now surface cooperative cancel results from the agent, and the editor's pending-prompt state stays consistent when a permission request is withdrawn mid-turn.
- Render `yolo` as a true boolean setting: the auto-approve toggle is now stored and displayed as a checkbox rather than as a sentinel string, and the corresponding `AGENTS.md` guidance has been updated.
- Move "Reasoning Effort" into the `model_config` category so it lives alongside the rest of the per-model knobs in the Settings UI.
- Use VS Code's native confirmation dialogs for destructive actions in the **Settings** view (e.g. removing an MCP server, deleting a skill, reverting to defaults), instead of rendering a custom in-webview confirm. The webview **Settings** editor is correspondingly simpler and faster to render.
- Apply the shared brand tokens consistently across the CLI Ink UI, the VS Code webview, the docs site, and the AGENTS guidelines, so primary/secondary/warning/error/success/info/muted accents come from a single source of truth.
- Render Mermaid diagrams in chat and in the planner, so fenced `mermaid` blocks from the assistant show as flowcharts/sequence/ER diagrams instead of raw source.
- Refresh bundled documentation and built-in skills, including updates to the ACP, CLI, and VS Code guides and reworked release/CD workflows (`.github/workflows/cd.yml`, `ci.yml`, `docs.yml`).

## [1.46.0]

- Add a richer Hooman settings experience in VS Code: the extension now exposes configurable settings for newly added root configuration fields, replaces the dedicated plan editor webview with a settings-focused editor experience, and keeps the shared ACP/settings protocol in sync with the expanded configuration surface.
- Improve core agent and CLI capabilities used by the extension: Hooman now supports working-directory skills, `topP` model configuration, modality-aware input blocks, gitignored-path protection for filesystem access, and improved plan-task/checklist handling.
- Refresh bundled documentation and built-in skills, including the new bump-and-release workflow used for repository releases.

## [1.45.4]

- CI/CD fixes only.

## [1.45.3]

- No more `node`/`npx` on your PATH required to run the agent: the extension now resolves the Hooman ACP launcher through a three-step ladder -- (1) an explicit `hooman.acp.command`/`hooman.acp.args` override is honored verbatim, (2) otherwise `bunx`/`npx` on PATH is used to run `hoomanjs@<extension version>` (preferring Bun), and (3) if neither is available it downloads a prebuilt, self-contained CLI tarball for your platform from the matching GitHub release (checksum-verified, extracted to `~/.hooman/cli/<version>/`) and runs it with VS Code's own bundled Node runtime. The download happens once per version behind the usual session loader plus a "downloading agent runtime" progress notification, is shared across concurrent sessions, and surfaces as a normal session-load error if it fails. Local inference runtimes (`node-llama-cpp`, and `mlex.js` on Apple Silicon) ship inside the downloaded tarball, so MLX/llama.cpp models work fully offline without a separate install step.

## [1.45.2]

- Make new tabs interactive immediately instead of waiting for ACP to bootstrap: clicking "+ new tab" or resuming a not-yet-loaded session now opens the tab right away with a dedicated **Starting session…** overlay (logo, spinner, and a three-line skeleton under a "Preparing your chat" header), the composer is disabled with its own "Starting session…" placeholder, the tab strip shows a spinner for tabs that are still bootstrapping (not just tabs that are busy with a turn), and the submit / drag-drop / paste / slash-command paths all stay quiet until the ACP session is ready -- so the chat feels responsive on cold start and queued prompts are no longer racing against the `session/new` roundtrip. The placeholder tab id is renamed to the real ACP session id once bootstrap completes, with no flicker of the empty state in between.
- Fix activated MCP tools that the agent could see in `search_tools` but couldn't actually call: `LazyToolRegistry.get()` now also looks up activated-by-name tools (respecting the active MCP tool set and current session mode) instead of only direct registry hits, so a tool that was activated via `activate_tools` resolves correctly the moment the agent tries to use it.
- Display Markdown tables nicely in chat: tables from the assistant (and any rendered Markdown) now render as actual bordered tables inside a rounded card -- per-cell padding, a subtle header tint that picks up the editor's active chrome, and a horizontal scroll bar when a row is wider than the chat -- instead of a run of loose `<p>` blocks with `---` separators.

## [1.45.1]

- Lazy MCP tool discovery to keep large servers off the prompt: connected MCP tools are no longer registered with the agent by default -- they are parked in a hidden catalog and exposed on demand via a new pair of read-only, approval-exempt tools, `search_tools` (natural-language query, default top-5 / max 10 results, with `name`, `description`, `server`, `readOnly`, `args`, `modes`, and per-tool `active` flag) and `activate_tools` (activate 1--10 named MCP tools for the current session, with per-tool `activatable` / `skipped` reasons). Activated MCP tools become available on the next model cycle, and a tool that is blocked by the current session mode (`ask` / `plan`) is skipped on activation rather than exposed. Built-in Hooman tools remain registered directly and bypass the discovery step.
- Fix MCP OAuth refresh logic so background reconnects no longer abort: the OAuth provider's `redirectUrl` now returns a deterministic `http://127.0.0.1[:<port>]/mcp/oauth/callback` fallback when no callback server is bound (instead of throwing), and the OAuth status check in both the core service and the VS Code settings UI now considers a token "authenticated" when a `refresh_token` is present even if `expires_in` / `expiresAt` has elapsed -- so expired-but-refreshable tokens stop flashing "expired" and stop re-prompting the user to log in.
- Make MCP discovery tool output deterministic and model-safe: `search_tools` now serializes each catalog entry through an explicit shape (`name`, `description`, `server`, `readOnly`, `args`, `modes`, optional `active`/`activatable`/`score`/`why`) instead of `JSON.parse(JSON.stringify(...))` round-trips, so live `Tool` instances can't leak through into tool results.
- Compact the Changes-panel header: the per-file **Undo all** and primary **Keep all** pills in the VS Code chat's pinned Changes panel are now tighter (`px-2 py-0.5` / `px-2.5 py-0.5` with shared transitions on hover) so the header doesn't dominate the panel on long change lists.

## [1.45.0]

- Custom editors for Hooman's own config files: `.hooman/config.json`, `.hooman/mcp.json`, and `.hooman/instructions.md` now open in dedicated VS Code custom-text-editor views (`Hooman Configuration`, `Hooman MCP`, `Hooman Instructions`) with a rich webview UI on top of the underlying JSON/Markdown, so settings can be edited visually without hand-writing the files.
- Manage providers, LLMs, MCP servers, web search, tool and prompt toggles from the new **Settings** view inside the chat activity bar: add/edit/delete providers and LLMs, switch the default model, add/edit/delete MCP servers (with per-server OAuth login/logout, project-vs-global scope, and configurable transport fields), and toggle the built-in tools and prompt sections.
- Browse, search, install, and uninstall skills in-place: a new **Skills** view inside the chat activity bar lists the locally installed skills, searches the `skills.sh` registry, and runs the `skills` CLI to add or remove skills without leaving VS Code.
- Project-local MCP overlays everywhere: MCP servers defined in a project's `.hooman/mcp.json` now overlay the global `~/.hooman/mcp.json` for both the chat and the `hooman mcp` CLI subcommands (`auth`, `logout`, `status`, etc.), and the Settings UI's MCP editor honors the same global/project scope when saving new servers.
- Better session tabs: the multi-chat tab bar is now styled like native VS Code editor tabs (active/inactive/hover backgrounds, focus top border, close-X on the tab), auto-scrolls the active tab into view as new tabs open, and routes close-actions only when the user clicks the close-X so the tab body keeps activating on click.
- "Implement this plan" prompt: clicking **Build** on a plan (from the plan editor, the plan menu, or a plan chip in chat) now submits `Implement this plan now: <path>` to the agent instead of the previous `Build this plan now: <path>` wording, so the model treats the request as an implementation step rather than a build/compile step.
- Plans require explicit approval: `exit_plan_mode` is no longer auto-approved by yolo or the always-allow list, the approval prompt no longer offers an "always allow" option for plan exits (CLI prompt and VS Code approval dialog), and the agent now has to get a per-plan confirmation before leaving plan mode.
- Configure UX polish: the `hooman configure` wizard gained dedicated screens for creating providers and LLMs (with provider-type selection and editable drafts) and clearer copy for OAuth and provider toggles, so adding a new model is a guided flow instead of a single all-in-one form.

## [1.44.1]

- Plan file structural improvements: entering plan mode now seeds a structured YAML frontmatter (`name`, `overview`, `tasks: []`, `status: pending`) so plans round-trip cleanly through the editor and CLI, the plan-mode prompt requires `name`/`overview`/`tasks` with `description` and `status` per task, and the agent-mode prompt keeps the plan's `tasks` section synchronized with `update_todos`. The plan editor's sidebar/checklist was renamed from "Todos" to "Tasks" to match the new frontmatter shape.

## [1.44.0]

- Send the selected editor text to Hooman Chat from the editor context menu: "Add Selection to Hooman Chat" / "Add Selection to New Hooman Chat", plus matching explorer-tree commands for selected files/folders, and a floating CodeLens over the active selection. The selection is staged as a composer chip and sent to the agent as a `resource_link` with a `#Lstart-Lend` fragment when applicable.
- Open links from rendered Markdown with the host editor instead of the webview: `http(s)`/`mailto` links go through `vscode.env.openExternal`, and relative or absolute filesystem paths open in an editor tab using the active session's cwd.
- Open plan files (`.plan.md`) in a dedicated custom-text-editor view: a richer plan editor with a parsed checklist, a Build menu (build / refresh / edit raw markdown), per-session mode/model pickers, and live sync between the chat's pinned plan checklist and the on-disk plan file. Plan files reached from any surface — markdown links in chat, the Changes-panel fallback, or attachment previews — route through the custom editor instead of the plain text editor.
- Fix full-turn cost accumulation in the usage footer: output tokens and cost now correctly sum across every model request in a turn (input/cached-input still reflect the latest request, matching the CLI TUI's per-turn meter), and the per-turn token totals update in real time as the turn progresses.
- Open multiple chats side-by-side: a new tab bar above the chat shows each session's title (with a spinner while busy, a pending-permission badge, and an unread dot when it finishes in the background), supports per-tab close with confirmation and a `+` button to open a new tab, persists tabs across reloads, and is capped at 8 open tabs per chat view. Each tab keeps its own transcript, plan, queued prompts, changes, downloads, draft, and usage footer.
- Copy or fork the latest assistant message: hovering it exposes a **Copy** icon (raw markdown to the clipboard, with a brief "Copied" check) and a **Fork** icon that duplicates the current chat into a new tab titled `<name> (fork)` with the full history, working directory, mode, and model preserved.
- Fix agent file edits leaving open editor tabs with an unsaved-buffer dot: `FsBackend.writeTextFile` now saves the open document immediately after the agent rewrites it, so the rewritten content is on disk and the tab is clean without a manual ⌘S.
- Refresh the Changes panel: hover-revealed icon Keep/Undo buttons (with screen-reader labels), a primary "Keep All" pill button, and Hooman's own plan files (`.plan.md`) no longer appear in the list.
- Add a retry strategy for transient model failures: a live "Request failed · retrying in Xs · attempt N/M" card in the chat with an expandable error detail, and exponential backoff up to 10 attempts for rate limits (HTTP 408/409/425/429), 5xx errors, and common network blips.
- Webview polish: render the agent's reasoning (expanded thought blocks) as markdown instead of plain preformatted text, and stop the chat or plan view from briefly flashing the wrong UI before the first route message lands — an unknown route now shows a friendly empty-state card.

## [1.43.1]

- Add a bundled local `mlx` provider for Apple Silicon on macOS 26+: the extension's packaged agent now ships MLX presets for Qwen3.5 9B, Nemotron 3 Nano 4B, and Gemma 4 12B, downloaded from the Hugging Face Hub on first use and run in-process via Metal.
- Show output tokens per second in the usage footer for the latest request, alongside the existing input, cache, output, context-window, and session-cost meters.
- Make local-model usage reporting more accurate: configured `llama-cpp` and `mlx` context windows now feed the context gauge, and MLX local inference is treated as free local execution rather than priced like a hosted API.

## [1.42.1]

- Fix session cost in the usage footer for local llama.cpp/Ollama models: local inference is free, so catalog prices for the hosted API of the same model id are no longer applied — only the context-window gauge shows for these providers now.
- The bundled llama.cpp models (Qwen3 1.7B, Qwen3.5 0.8B, Gemma 4 E2B) now default to GPU-accelerated inference (Metal/CUDA/Vulkan, auto-detected) and are pinned to their full training context windows out of the box.

## [1.42.0]

- Add a model download strip above the composer: live progress (bar, percent, transferred/total size, speed, ETA — per shard for sharded GGUFs) while a local llama.cpp model downloads its weights on first use, fed by a new `_hoomanjs/model_download` ACP notification.
- The bundled agent now ships a local `llama-cpp` provider that runs GGUF models in-process via node-llama-cpp — the new out-of-the-box default, with Qwen3 1.7B (default), Qwen3.5 0.8B, and Gemma 4 E2B presets downloaded from the Hugging Face Hub on first use. No API keys needed for the first prompt.
- Harden the agent's stdio discipline in ACP mode: all stray console/SDK logging is routed away from stdout so library chatter can't corrupt the JSON-RPC channel.

## [1.41.1]

- Fix the publisher ID so the extension can be published to the VS Code Marketplace.
- Fix token usage reporting for MiniMax models in the usage footer.
- Fix a prompt-cache invalidation issue that could bust the Anthropic/Bedrock prefix cache on every turn.

## [1.41.0]

- Initial public release: a self-contained chat panel in the activity bar, backed by `hooman acp`.
- Streaming markdown, collapsible thinking, tool-call cards, pinned Plan/Changes/Queued panels, and a token-usage footer.
- Native diff review (Keep/Undo) for agent edits via the pinned Changes panel.
- Mid-turn steering, prompt queueing, and attachment support (files, folders, images, pasted/dropped content).
- Session picker, status bar item, and slash-command autocomplete.
