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
    <img src="docs/public/screenshots/ask-mode.png" alt="Hooman Ask mode explaining how to count unread books in JavaScript" width="640" />
    <img src="docs/public/screenshots/agent-mode.png" alt="Hooman Agent mode reviewing a reading progress function in VS Code" width="800" />
    <img src="docs/public/screenshots/daemon-command.png" alt="Hooman daemon showing idle, running and disposed book club sessions" width="800" />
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

## Quick start

macOS & Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/install.ps1 | iex
```

You can also run `npx hoomanjs` or `bunx hoomanjs`, install globally with `npm i -g hoomanjs` or `bun add -g hoomanjs`, or use [Docker](https://vaibhavpandey.com/hooman/guides/docker/).

Run `hooman` after installation. On first launch, choose an inference provider and optionally set up web search. Run `hooman setup` to change these choices later. See [Getting started](https://vaibhavpandey.com/hooman/getting-started/) for a walkthrough.

## Why Hooman

- **Full-stack, not single-surface** — CLI, VS Code, ACP, daemon channels, and Design mode share one runtime and one local config.
- **Local-first by default** — first-run setup offers llama.cpp (GGUF) and Apple Silicon MLX; weights download on demand; no API key required to start. Setup enables [llama.cpp prompt caching](https://vaibhavpandey.com/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) with `"promptCache": true` in provider options. Omitting the field disables prompt reuse in memory and on disk. [MLX setup](https://vaibhavpandey.com/hooman/guides/configuration/models/mlx/#sessions-and-prompt-caching) enables memory reuse with `"promptCache": {}`. Disk snapshots require `"persist": true` inside that object.
- **Enterprise-friendly** — MIT license, BYOK, OpenAI-compatible custom base URLs, no telemetry, data residency under your control.
- **Most-featured agent toolkit** — Agent / Plan / Ask / Design modes, MCP + OAuth, skills, subagents, approvals, background shell jobs, context & cost tracking.

## Features

- [Models](https://vaibhavpandey.com/hooman/guides/configuration/models/) — run locally, connect to a hosted provider like [Google](https://vaibhavpandey.com/hooman/guides/configuration/models/google/), or use an OpenAI-compatible endpoint.
- [Modes](https://vaibhavpandey.com/hooman/guides/modes/) — switch between Agent, Plan, Ask and [Design](https://vaibhavpandey.com/hooman/guides/modes/design/).
- [Voice chat](https://vaibhavpandey.com/hooman/guides/voice/) — dictate requests, steer a running task and hear replies in the CLI or VS Code. Setup configures audio.cpp with Cohere Transcribe 2.0 Nano for transcription and Pocket TTS with Alba for spoken replies. The CLI and VS Code show download progress when you first use voice. Choose other [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf) or enter a local model path in Voice settings. While listening, Hooman can share window titles and screenshots by default.
- [Browser](https://vaibhavpandey.com/hooman/guides/browser/) and [desktop](https://vaibhavpandey.com/hooman/guides/computer/) automation — navigate pages, interact with apps and fill forms.
- [Passwords and secrets](https://vaibhavpandey.com/hooman/guides/credentials/) — manage encrypted logins and OS vault entries, then [reference secrets in configuration](https://vaibhavpandey.com/hooman/guides/credentials/#use-secrets-in-configuration).
- [MCP](https://vaibhavpandey.com/hooman/guides/mcp/) — connect local and remote tools, authenticate with OAuth and automate channels with `hooman daemon`.
- [Skills](https://vaibhavpandey.com/hooman/guides/skills/) — use built-in workflows or add your own for a project or user account.
- [Plugins](https://vaibhavpandey.com/hooman/guides/plugins/) — install Agent Plugins with skills, MCP servers, hooks and read-only subagents using `hooman plugin`.
- [Tools](https://vaibhavpandey.com/hooman/guides/tools/) — search files, run background commands and delegate read-only tasks to subagents.
- [Desktop notifications](https://vaibhavpandey.com/hooman/guides/cli/#desktop-notifications) — get alerts for questions, approvals and completed turns.
- [VS Code](https://vaibhavpandey.com/hooman/guides/vscode/) — chat, track plans, review edits and manage background terminals in the editor.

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
npm run bundle:cli       # native CLI release runtime in dist-bundles/runtime/
```

After making any code change, run both `npm run typecheck` and `npm run build`. See [`AGENTS.md`](AGENTS.md) for the full repository layout and contributor notes, and [Development](https://vaibhavpandey.com/hooman/development/) in the docs for the release workflow.

### Desktop app

With Node.js 24 and the root dependencies installed, run these commands from the repository root.

```sh
npm --prefix src/desktop ci
npm run desktop:dev
```

The Electron app shares the CLI's Hooman profile. On first launch, choose a model provider in the app. See [Desktop development](src/desktop/README.md) for verification and platform packaging.

## License

MIT. See [`LICENSE`](LICENSE).

Built by [Vaibhav Pandey](https://vaibhavpandey.com/) · [GitHub](https://github.com/vaibhavpandeyvpz) · [LinkedIn](https://www.linkedin.com/in/vaibhavpandeyvpz/)
