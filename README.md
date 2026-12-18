<div align="center">
  <img src="docs/src/assets/logo.svg" alt="Hooman logo" width="128" />
  <h1>Hooman</h1>
  <p>
    <strong>The full-stack open-source agentic ecosystem.</strong><br />
    Local-first with llama.cpp &amp; MLX. BYOK or your own inference endpoints.<br />
    CLI · VS Code · ACP · daemon channels · Design mode — one MIT-licensed runtime.
  </p>
  <p>
    <a href="https://nodejs.org"><img src="https://img.shields.io/badge/runtime-Node.js-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js" /></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/language-TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript" /></a>
    <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/license-MIT-0091cd" alt="MIT" /></a>
    <a href="https://github.com/vaibhavpandeyvpz/hooman/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/vaibhavpandeyvpz/hooman/ci.yml?branch=main&label=ci" alt="CI" /></a>
    <a href="https://github.com/vaibhavpandeyvpz/hooman/actions/workflows/docs.yml"><img src="https://img.shields.io/github/actions/workflow/status/vaibhavpandeyvpz/hooman/docs.yml?branch=main&label=docs" alt="Docs" /></a>
    <a href="https://github.com/vaibhavpandeyvpz/hooman/stargazers"><img src="https://img.shields.io/github/stars/vaibhavpandeyvpz/hooman?style=flat" alt="GitHub Repo stars" /></a>
    <a href="https://github.com/vaibhavpandeyvpz/hooman/commits/main"><img src="https://img.shields.io/github/last-commit/vaibhavpandeyvpz/hooman" alt="GitHub last commit" /></a>
  </p>
  <p>
    <img src="docs/public/screenshots/ask-mode.png" alt="Hooman CLI" width="480" />
    <img src="docs/public/screenshots/agent-mode.png" alt="Hooman in VS Code" width="640" />
    <img src="docs/public/screenshots/daemon-command.png" alt="Hooman daemon dashboard" width="640" />
  </p>
  <p>
    <strong><a href="https://vaibhavpandey.com/hooman/">Website</a></strong> ·
    <strong><a href="https://vaibhavpandey.com/hooman/getting-started/">Docs</a></strong> ·
    <strong><a href="https://vaibhavpandey.com/hooman/guides/vscode/">VS Code Extension</a></strong>
  </p>
</div>

Hooman is a mature, local-first AI agent runtime for teams that want the full stack — not a thin chat wrapper. It reads your codebase, edits files, runs commands, automates channels, and ships design artifacts — from a terminal, VS Code, or any [Agent Client Protocol](https://agentclientprotocol.com) client.

**Open source (MIT). No account. No telemetry.** Bring your own keys, point at private inference endpoints, or run fully offline with llama.cpp / MLX. Home configuration and sessions live under `~/.hooman`. Named secrets and the password encryption key live in the OS credential store.

| Surface         | What it is                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `hooman chat`   | Stateful Ink TUI with modes, slash commands, and live cost/context                                                          |
| `hooman exec`   | One-shot agent runs for scripts and CI                                                                                      |
| `hooman daemon` | Channel-driven MCP automation (Slack, Telegram, cron, …) with a live terminal dashboard                                     |
| `hooman acp`    | ACP agent over stdio — powers the [VS Code extension](https://vaibhavpandey.com/hooman/guides/vscode/) and editors like Zed |
| Design mode     | HTML → preview → Figma / Sketch / PDF / PPTX                                                                                |

Use [credential references](https://vaibhavpandey.com/hooman/guides/credentials/#use-secrets-in-configuration) such as `${secret:openai:api-key}` to keep values in the OS credential store. Create the matching entry with `hooman secret create openai:api-key` or use **Copy reference** in VS Code. Use references for provider and search keys, AWS credentials, Hugging Face tokens, custom headers, MCP environment values and OAuth client credentials.

## Quick start

macOS & Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/install.ps1 | iex
```

Or skip the installer and run `npx hoomanjs` / `bunx hoomanjs`, or install with `npm i -g hoomanjs` / `bun add -g hoomanjs`. On first run (when `~/.hooman/config.json` is missing), a **setup** wizard asks for an inference provider. Choose **Skip web search** to start with only an LLM. Transcription, decisions and speech synthesis need no setup for typed chat. Re-run anytime with `hooman setup`. Full walkthrough: [Getting Started](https://vaibhavpandey.com/hooman/getting-started/).

### Docker

The multi-architecture image includes Node.js 24, the latest npm, Bun/`bunx`, uv/`uvx`, Go, Git, ripgrep, native build tools, and Playwright Chromium for JavaScript, Python, Go, and browser-based workflows. `hooman chat` is the default command.

```bash
docker run --rm -it \
  --ipc=host \
  -v hooman-data:/home/hooman/.hooman \
  -v "$PWD:/workspace" \
  ghcr.io/vaibhavpandeyvpz/hooman:latest
```

Run `setup` once to create `config.json` in the `hooman-data` volume. To use existing host configuration instead, mount it read-write with `-v "$HOME/.hooman:/home/hooman/.hooman"`. The container runs as the non-root `hooman` user (UID/GID 1000), and its working directory is `/workspace`; mount a project there so Hooman can operate on it.

Pass another CLI command after the image name when needed:

```bash
docker run --rm ghcr.io/vaibhavpandeyvpz/hooman:latest --version
docker run --rm -it -v hooman-data:/home/hooman/.hooman ghcr.io/vaibhavpandeyvpz/hooman:latest setup
docker run --rm -i -v hooman-data:/home/hooman/.hooman -v "$PWD:/workspace" ghcr.io/vaibhavpandeyvpz/hooman:latest exec "Summarize this repository"
```

Stable release tags publish `latest`, the full version and major/minor tags. Alpine is not used because Hooman's Playwright browser features require glibc and do not support Alpine's musl runtime.

## Google authentication

Google chat models and Gemini Live transcriptions can share a named Google provider. In **Providers**, choose one method.

- For Vertex AI, run `gcloud auth application-default login` once for local development, enable the Vertex AI API, enter the project ID, and set `auth` to `adc`. Location defaults to `global`. Leave the key and secret fields blank.
- For the Gemini Developer API, create a key in [AI Studio](https://aistudio.google.com/apikey), save it with `hooman secret create gemini:api-key`, and set `apiKey` to `${secret:gemini:api-key}`. Billing and quotas are separate from Vertex AI.

```json
{
  "providers": [
    {
      "name": "Vertex AI",
      "provider": "google",
      "options": {
        "auth": "adc",
        "project": "my-project",
        "location": "global"
      }
    },
    {
      "name": "Gemini Developer API",
      "provider": "google",
      "options": { "auth": "apiKey", "apiKey": "${secret:gemini:api-key}" }
    }
  ]
}
```

Choose the provider by name in `llms` or `transcriptions`. For example, use `gemini-3.5-flash` for chat and `gemini-3.5-transcribe-live` for streaming audio. Cloud Speech-to-Text V2 is a separate service and requires the Cloud Speech API.

## Voice chat

Use **Voice** in `hooman config` (or `/config` in chat) or the global VS Code settings editor. Save a named transcription model and restart voice to apply a change. Transcription is independent of the chat model. Only global settings can select the microphone destination.

- `/voice test` transcribes one utterance without submitting it to the agent. The selected provider still receives the speech.
- `/voice` toggles listening. `/voice on` and `/voice off` set it explicitly. In VS Code the microphone is between Attach and Send.
- Wait for **Listening**. A completed utterance starts a turn or steers the running one. Partial captions do not submit text. Speech can delay the next tool or browser/desktop batch step. A command already sent to an app can still finish.
- Escape in the focused composer stops voice and cancels the current turn. Use normal approval controls for permission requests.

The global `transcriptions` array follows the `llms` convention. Use a display name, reference a saved provider by name, and keep the deployment alias under `options.model`. The first model is used when none is marked as default. `voice.decision.provider` selects a saved provider for routing. `voice.tts.provider` selects a speech engine, and `voice.tts.connection` names its saved provider when needed. See the [voice guide](docs/src/content/docs/guides/voice.md) for tested configuration examples.

The default is local recognition and native playback of short final replies. `voice.tts.streaming` defaults to `true` for cloud audio. For ElevenLabs, store a key with `hooman secret create elevenlabs:api-key` and set `voice.tts.provider` to `elevenlabs` without a connection. `/voice test` checks transcription alone.

Enable **Voice decisions** in global voice settings to classify confirmed transcripts in any language. Select a saved Google or OpenAI provider and its decision model. LiteLLM uses the OpenAI connection and your deployment alias. Restart voice after saving. Without a decision provider, spoken requests go to chat. The following transcription example assumes a saved provider named `LiteLLM OpenAI` with the indicated deployment. Omit the second entry for local recognition alone.

```json
{
  "transcriptions": [
    {
      "name": "Zipformer Multilingual",
      "provider": "local",
      "options": {
        "model": "sherpa-onnx-streaming-zipformer-ar_en_id_ja_ru_th_vi_zh-2025-02-10",
        "language": "multi",
        "device": "cpu",
        "threads": 2
      },
      "default": true
    },
    {
      "name": "GPT Live Transcribe",
      "provider": "LiteLLM OpenAI",
      "options": { "model": "openai-gpt-live-transcribe", "transport": "live" },
      "default": false
    }
  ]
}
```

| Provider          | Setup                                                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local (default)   | First use downloads a checksum-verified multilingual Sherpa-ONNX Zipformer archive (~259 MB). Requires system tar with bzip2 support. For a compatible custom streaming transducer, set a folder containing encoder.onnx, decoder.onnx, joiner.onnx and tokens.txt. |
| Google Cloud      | Choose `google-cloud` for Speech-to-Text V2. Set project, location, model and language. Leave `credentialsFile` blank for ADC or supply the absolute path to a service account JSON file.                                                                           |
| Gemini Live       | Select a saved Google provider using Vertex AI with ADC or the Gemini Developer API. Choose a live transcription model and optionally a language hint.                                                                                                              |
| OpenAI            | Choose a saved direct provider or use `openai` with `apiKey` set to `${secret:openai:api-key}`. Defaults to `gpt-live-transcribe`.                                                                                                                                  |
| Deepgram          | Choose `deepgram` with `apiKey` set to `${secret:deepgram:api-key}`. The streaming default is `nova-3` with language `multi`.                                                                                                                                       |
| Amazon Nova Sonic | Select a saved Bedrock provider with a region and an AWS profile or access key pair for signing streaming events. Defaults to `amazon.nova-2-5-sonic`. Hooman forwards only user transcripts to chat. Sonic can generate billable responses that Hooman discards.   |
| LiteLLM           | Select a saved OpenAI-compatible provider with a proxy URL. Set the deployment alias and choose `live` for realtime captions or `file` to upload a WAV after each utterance.                                                                                        |

For direct OpenAI and Deepgram, put the reference in `options.apiKey`. Save the key once using `hooman secret create deepgram:api-key` or `hooman secret create openai:api-key`. The audio worker reads the selected secret at startup. Keep key values out of model options.

Under **Voice → Transcription models**, choose a local model by name or language. The catalog includes English, compact English 20M and multilingual (Arabic, English, Indonesian, Japanese, Russian, Thai, Vietnamese and Chinese). Language selects a compatible model. The multilingual model detects speech without a forced language. Each model downloads once on first use. For your own model, choose **Custom folder** (`model: "custom"` and an absolute `modelDir`). Set `threads` to an integer from 1 to 64 for CPU work.

**Local devices** — CPU is the default on macOS, Windows and Linux. On Windows or Linux x64 with a compatible NVIDIA driver, select `cuda` to download and verify the optional CUDA 12 and cuDNN 9 runtime on first use (about 2 GB, allow 6 GB of free space). Linux requires tar and bzip2 for models, plus unzip for CUDA. Hooman caches the libraries privately and leaves system paths unchanged. Choose `auto` to use an installed CUDA runtime when detected or CPU otherwise, without downloading GPU libraries. Restart voice and check the device beside **Listening**. CPU can be faster for short streaming chunks.

Cloud models send speech to the configured service. Local recognition keeps microphone audio on the device. Submitted transcripts go into ordinary chat history and to the configured chat model. The default microphone must be available to the CLI process. Listening ends after five minutes of inactivity. A continuous utterance exceeding 30 seconds stops capture without submitting the fragment.

Spoken replies, foreground details and screenshots are on by default while listening. Open **Voice → Window sharing** to manage app details, control labels and screenshots. To keep window titles and images out of chat, disable foreground and screenshot sharing before starting voice. Restart voice after changing settings.

- **Spoken replies** defaults to native playback through Windows SAPI, macOS `say`, or Linux `espeak-ng` or `espeak`. Under **Spoken replies**, enable playback to configure the voice, speed and supported streaming options or choose OpenAI, LiteLLM, Google Cloud, Gemini or ElevenLabs. Cloud providers receive the spoken text. Choose **Off**, **Final replies only** (default), or **Progress and final replies**. Set `voice.readback` to `false` for silence. With readback on, set `voice.speechMode` to `"progress"` for brief updates during voice tasks or `"final"` for final replies only. Restart voice after saving. Speak to interrupt playback. Headphones help reduce echo and keep replies private.
- **Share foreground window details** (`voice.foreground`) lets a voice decision identify the active window. For other voice requests the app and title can go to your chat model and enter chat history. Hooman skips missing, stale or changing observations. This option alone captures no images.
- **Share screenshots** (`voice.screenshot`) continuously samples the focused window and keeps a recent image in memory while listening. Try “What does my note say?” or “Which choices are on this page?” Use a chat model with image input enabled. The CLI captures the focused window on its own machine. It skips stale frames and detected window changes, and never waits for a screenshot to submit speech. If capture is unavailable the request stays text-only.

With screen context on, a voice decision can compare the focused window with the last full reference frame locally. A visible change alone cannot confirm an action succeeded. Hooman reuses a full frame in the model request when available and adds up to two cropped updates for small edits. It falls back to a full image for broader changes or a missing reference.

Voice decisions can cancel work, stop listening or request a single foreground action through the `computer` tool. Supported browsers accept navigation, scrolling, tab, zoom and Find shortcuts. The regular `browser` tool stays available to the agent. Tool visibility and approvals still apply.

Enable **Share control labels for named clicks** (`voice.controls`, off by default) together with foreground sharing and a decision provider. While idle in Agent mode, Hooman reads the focused app’s accessibility tree during speech. It sends up to 32 control labels and roles with the confirmed transcript in the same decision request. Labels may contain private text, even with screenshots off. Hooman skips duplicate labels, rechecks the window and selected control before clicking and uses no fuzzy text matching. Ambiguous or unavailable choices go to chat.

**Privacy** — With screen context on, each spoken request or correction can add a full JPEG to saved chat history. Earlier images may travel with later chat history. The transcription service receives no images. Window titles and images may expose private information even with title filtering. Stop voice before switching to sensitive material. Typed messages, voice controls and `/voice test` do not attach a fresh screenshot.

Stopping voice closes the microphone. Hooman can keep the local recognizer loaded for up to 90 seconds for faster restarts.

### Voice over ACP stdio

Check `agentCapabilities._meta["hoomanjs/voice"]` before activation. After a user gesture, request `_hoomanjs/voice` with `{sessionId, action: "start", generation}`. Choose a fresh unique generation string each time. Optional `test: true` stops after one transcript. The microphone belongs to the machine running ACP. No audio crosses stdio.

Subscribe to notifications on the same method. Match sessionId and generation. Display status, speech and partial events transiently. Ignore empty events and reset on error. For a normal final, route text exactly once through session/prompt, using `_meta["hoomanjs/steer"]` during an active turn. If a final contains `command` set to `cancel` or `off`, the server has handled a voice control. Exclude that final from prompts. Never submit a test final. Send action `stop` with the same identifiers on deactivation. Close the connection on client exit.

## Passwords and secrets in VS Code

Run **Hooman: Manage passwords and secrets** from the Command Palette or the Hooman settings menu. Search the same entries used by the CLI, edit metadata, replace values in a masked prompt or delete with confirmation. Copy places the value on the system clipboard. For agent-assisted entry, see [Passwords and secrets](https://vaibhavpandey.com/hooman/guides/credentials/), [Browser use](https://vaibhavpandey.com/hooman/guides/browser/) and [Computer use](https://vaibhavpandey.com/hooman/guides/computer/).

## OS secrets

Use `hooman secret` to manage values in Hooman’s OS credential store. A bare name such as `github_token` means `secret:github_token`. Use a qualified `service:name` to access another service’s entries, including those saved through masked prompts.

```bash
hooman secret create github_token
hooman secret list
hooman secret search github
hooman secret get secret:github_token
hooman secret update github_token
hooman secret delete github_token
```

Create and update accept hidden input or stdin. They strip one trailing line ending from piped input. Create rejects existing entries, and update requires an existing entry. List and search print qualified names only. Search ignores case. Get writes the value to stdout without a trailing newline. Delete takes effect immediately. The internal encryption key is excluded from these commands.

Library users can instantiate `SecretService` with an optional `SecretBackend`. The default backend opens the OS vault lazily. Pass a secret service to `new CryptService(service)` to use that vault for encryption. Use the same context string for `encrypt(value, context)` and `decrypt(ciphertext, context)`.

## Local passwords

Use a unique, non-sensitive name for each login. Names, optional usernames, and app names are stored in plaintext and support case-insensitive substring search. Plain list and search print only entry names. `hooman passwd list --json` includes usernames and apps. In Agent mode, `search_credentials` searches the same fields and qualified OS secret names. Omit `source_type` to search both stores or set it to `password` or `secret`. Each match provides `source_type` and `source` for `fill_credential` without returning credential values. With shell tools enabled, `fill_credential` takes `target_type` (`desktop_app` or `browser`), `target`, `source_type` (`password` or `secret`), and `source` (the saved name). Supply `field` (`username` or `password`) only for a password entry. Each call fills one field and returns only its status.

```bash
hooman passwd create work/github --username alice --app GitHub
hooman passwd list
hooman passwd search git
hooman passwd get work/github
hooman passwd get work/github --field username
hooman passwd get work/github --field app
hooman passwd update work/github --username alice-work
hooman passwd update work/github --clear-app
hooman passwd update work/github
hooman passwd delete work/github
```

Create and update without field options read a password from a hidden prompt or stdin, removing one trailing line ending from piped input. Updating a username or app keeps the password unchanged unless you add `--password`. Use `--clear-username` or `--clear-app` to remove an optional field. By default, get writes the decrypted password to stdout without adding a newline. Avoid logging its output. Delete takes effect immediately.

Hooman stores AES-256-GCM encrypted passwords in `~/.hooman/hooman.db` (or under `HOOMAN_HOME`). Hooman applies bundled Prisma migrations automatically when opening this shared database. Hooman loads the shared encryption key only when encrypting or decrypting a value and caches it for the process lifetime. When first encrypting a password in an empty vault, it generates a random 256-bit key if needed and saves it in the OS credential store. The key is shared across Hooman home directories for the same OS account. Keep the original key when migrating or restoring the database. Losing it makes the saved passwords unreadable.

Library users can call `await PasswordService.open()` for Prisma with SQLite or pass a custom `PasswordBackend` to `open(backend)`. The service handles encryption before writes and decryption after reads. Call `await service.close()` when finished.

## Why Hooman

- **Full-stack, not single-surface** — CLI, VS Code, ACP, daemon channels, and Design mode share one runtime and one local config.
- **Local-first by default** — first-run setup offers llama.cpp (GGUF) and Apple Silicon MLX; weights download on demand; no API key required to start.
- **Enterprise-friendly** — MIT license, BYOK, OpenAI-compatible custom base URLs, no telemetry, data residency under your control.
- **Most-featured agent toolkit** — Agent / Plan / Ask / Design modes, MCP + OAuth, skills, subagents, approvals, background shell jobs, context & cost tracking.

## Features

- **Providers:** `anthropic`, `azure`, `bedrock`, `google`, `groq`, `llama-cpp`, `minimax`, `mlx`, `moonshot`, `ollama`, `openai`, `openrouter`, `xai` — see [Models](https://vaibhavpandey.com/hooman/guides/configuration/models/)
- **Modes:** `agent` / `plan` / `ask` / `design` plus a separate Yolo auto-approve toggle — see [Modes](https://vaibhavpandey.com/hooman/guides/modes/) and [Design](https://vaibhavpandey.com/hooman/guides/modes/design/)
- **Computer use:** the built-in `hooman-computer-use` skill uses [Agent Browser](https://agent-browser.dev/) for browser workflows and [Agent Desktop](https://github.com/vercel-labs/agent-desktop) for desktop GUI tasks. In Agent mode, the `browser` tool batches actions in a named session and shows a page border, cursor and field highlights on desktop. With Chrome for Testing or extension-enabled Chromium, a native blue **Hooman** tab group follows the active tab in the dedicated browser. Pinned tabs and existing groups are left alone. If the group is missing, run `agent-browser install` to install Chrome for Testing and start a fresh session. Set `AGENT_BROWSER_HEADED=false` before starting Hooman for headless operation and clean captures. Linux without a display defaults to headless.
  To reuse an authorized Chrome profile, list profiles with `commands: [["profiles"]]` and pass its `directory` as `profile` when starting a new browser session. An absolute path selects a dedicated persistent profile. Continue with the same session and `reuse: true`, omitting `profile`.
  The `computer` tool batches native app actions using accessibility controls. It starts a session with tracing off, displays a Hooman cursor and control highlights where supported, and shares its session with `fill_credential`. Ending the session leaves the application open.
- **MCP:** `stdio`, `streamable-http`, `sse` with OAuth (DCR + CIMD), lazy tool discovery, and `hooman daemon` channels — see [MCP](https://vaibhavpandey.com/hooman/guides/mcp/)
- **Skills:** nine built-ins covering coding, design, browser and desktop use, credentials, session history, configuration, MCP, channels and skill management, `~/.hooman/skills`, and project-local `.hooman/skills` — see [Skills](https://vaibhavpandey.com/hooman/guides/skills/)
- **Tools:** filesystem (respects `.gitignore`), ripgrep `grep`, background shell (`run_in_background` / `shell_output` / `shell_stop`), `ask_user`, and read-only `launch_subagent` kinds — see [Tools](https://vaibhavpandey.com/hooman/guides/tools/)
- **Masked credentials:** Hooman uses [credicrypt](https://github.com/vaibhavpandeyvpz/credicrypt) to store masked answers in Windows Credential Manager, macOS Keychain, or Linux Secret Service (requires a D-Bus session and an unlocked provider). Pass `secret_name` to `ask_user` to save or replace a credential. For example, `github_token` is saved under service `ask_user` and returned as `ask_user:github_token`. Pass that full name as `source` to `fill_credential` with `source_type` set to `secret` across sessions. Names are visible in tool history. Run `hooman secret delete ask_user:github_token` to remove the saved copy. Revoke the token separately at its provider. The corresponding native vault key is `hooman:ask_user:github_token`. Colons are reserved in service and secret names. If the vault is unavailable, masked input fails without writing a file.
- **Desktop notifications:** Local interactive `hooman chat` and `hooman exec` runs send branded alerts for questions, approvals, and completed turns. Use `hooman chat --quiet` or `hooman exec --quiet "prompt"` to disable only the alerts. Redirected, CI, and SSH runs stay quiet. VS Code uses the same core sender, only when its window is unfocused. On macOS 13+, Hooman downloads and caches a pinned, verified copy of Alerter in the background on the first alert eligible for **Show**. Alerter uses the Hooman icon and offers **Show**, **Review approval**, or **Answer in Hooman**. These actions bring VS Code or a recognized terminal app to the front; replies and approvals stay in Hooman. If Alerter is unavailable, Hooman falls back to an informational alert. Windows and Linux use `node-notifier` when available, with native fallbacks.
- **VS Code:** native chat panel with Mermaid, plan checklists, Changes keep/undo, fork/copy, turn revert, and background-terminals strip — see [VS Code](https://vaibhavpandey.com/hooman/guides/vscode/)

See the [full documentation](https://vaibhavpandey.com/hooman/) for CLI commands, configuration, provider setup, and more.

## Related

**Looking for a focused web UI** for chat and agent configuration with a lighter surface on top of the same stack? See [**Zero**](https://github.com/vaibhavpandeyvpz/zero) — [README](https://github.com/vaibhavpandeyvpz/zero#readme).

## Development

```bash
npm install
npm run dev -- --help    # run the CLI with tsx
npm run lint             # ESLint for TypeScript, including the VS Code extension
npm run typecheck        # tsc --noEmit
npm run build            # tsc + copy bundled assets to dist/
```

After making any code change, run both `npm run typecheck` and `npm run build`. See [`AGENTS.md`](AGENTS.md) for the full repository layout and contributor notes, and [Development](https://vaibhavpandey.com/hooman/development/) in the docs for the release workflow.

## License

MIT. See [`LICENSE`](LICENSE).

Built by [Vaibhav Pandey](https://vaibhavpandey.com/) · [GitHub](https://github.com/vaibhavpandeyvpz) · [LinkedIn](https://www.linkedin.com/in/vaibhavpandeyvpz/)
