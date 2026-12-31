---
title: Getting Started
description: Install Hooman Desktop and run your first coding task with a local model on macOS, Windows or Linux.
---

Hooman is an open-source coding agent. Run a model on your own computer to understand a project, edit files and run tests. Local models need no account or API key.

## Start with Desktop

1. [Download Hooman Desktop](/hooman/#download) for macOS, Windows or Linux, or [use a package manager](#desktop-package-managers). Desktop includes its own CLI and runtime.
2. Launch the app and select **llama.cpp** or, on Apple silicon, **MLX**. Choose **Skip web search** to start locally.
3. Open a repository using the folder button. If you haven't reviewed the project's hooks, MCP servers and saved approvals, choose **Continue without trust**.
4. In **Ask** mode, try “Which file starts this app, and how do I run its tests?” The first request downloads your model. Once cached, local inference works offline.
5. Switch to **Agent** mode to make a small change. Review the diff and test output before choosing **Keep** or **Undo**.

![Hooman Desktop showing a change to a trip speed calculation and a test run](/hooman/screenshots/desktop.png)

Desktop, VS Code and the CLI share configuration in `~/.hooman`. Hooman stores sessions per project and uses the OS credential store for [secrets and the password encryption key](/hooman/guides/credentials/).

## Desktop package managers

### macOS

Install with Homebrew on Apple silicon or Intel.

```sh
brew install --cask vaibhavpandeyvpz/tap/hooman
```

### Windows

On Windows x64, choose one command. For Chocolatey, open PowerShell as administrator.

**WinGet**

```powershell
winget install --exact --id VaibhavPandey.Hooman
```

**Chocolatey**

```powershell
choco install hooman
```

### Debian and Ubuntu

On amd64 or arm64, add the [signed APT repository](https://github.com/vaibhavpandeyvpz/packages#debian-and-ubuntu) once. This checks the signing key and limits its use to this repository. If you already added it for APK Studio, skip to the install command.

```sh
base=https://github.com/vaibhavpandeyvpz/packages/releases/download/apt
key=$(mktemp) &&
  curl -fsSL "$base/vaibhavpandey.gpg" -o "$key" &&
  echo "a266d564444e3f875f4defa54632d02b8096084b312ffafb15b484225f79d822  $key" | sha256sum -c - &&
  sudo install -Dm644 "$key" /etc/apt/keyrings/vaibhavpandey.gpg &&
  rm -f "$key" &&
  echo "deb [signed-by=/etc/apt/keyrings/vaibhavpandey.gpg] $base ./" | sudo tee /etc/apt/sources.list.d/vaibhavpandey.list &&
  sudo apt update
```

Install Hooman Desktop. Future updates come through APT.

```sh
sudo apt install hooman-desktop
```

### Other Linux distributions

Download the [AppImage for x64 or ARM64](/hooman/#linux), mark it executable in your file manager and open it.

## Other ways to install

<div class="sl-flex" style="gap: 1rem; flex-wrap: wrap; margin-top: 1.5rem;">
  <a href="/hooman/quickstart-cli/" class="hooman-path-card">
    <strong style="font-size: 1.05rem;">Terminal / CLI →</strong>
    <p style="margin: 0.5rem 0 0; color: var(--sl-color-gray-2);"><code>curl | bash</code>, <code>npx</code>, or <code>bunx</code> — no clone, no build.</p>
  </a>
  <a href="/hooman/guides/docker/" class="hooman-path-card">
    <strong style="font-size: 1.05rem;">Docker →</strong>
    <p style="margin: 0.5rem 0 0; color: var(--sl-color-gray-2);">A multi-architecture GHCR image with Node.js, Bun, uv, Go, and Chromium included.</p>
  </a>
  <a href="/hooman/quickstart-vscode/" class="hooman-path-card">
    <strong style="font-size: 1.05rem;">VS Code →</strong>
    <p style="margin: 0.5rem 0 0; color: var(--sl-color-gray-2);">A native chat panel in the activity bar, from the Marketplace.</p>
  </a>
</div>

## Requirements

- For the standalone CLI, use [Node.js](https://nodejs.org) `>= 24` or [Bun](https://bun.sh) `>= 1.1`
- Credentials or a local runtime for whichever LLM provider you choose — see [Models](/hooman/guides/configuration/models/)

By default Hooman's first-run **setup** wizard offers local [llama.cpp](/hooman/guides/configuration/models/llama-cpp/) presets for [Gemma 4 E2B](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF) and [Qwen3.5 2B](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) on `Q4_K_M`, plus — on Apple Silicon — local [MLX](/hooman/guides/configuration/models/mlx/) presets for [Gemma 4 E2B](https://huggingface.co/mlx-community/gemma-4-e2b-it-OptiQ-4bit) and [Qwen3.5 2B](https://huggingface.co/mlx-community/Qwen3.5-2B-OptiQ-4bit). All four presets use a 128K context window (131,072 tokens). You can finish setup with no API keys; the first local model you use downloads from the Hugging Face Hub on demand with live progress (percent, size, speed, ETA) shown in every surface. Swap in a hosted provider during setup or later via `hooman config` / Settings whenever you're ready.

For llama.cpp, setup enables [prompt caching](/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) with `"promptCache": true` in the provider’s `options`. Omit the field or set it to `false` to disable reuse in memory and on disk.

## Explore by task

| I want to…                            | Start here                                                         |
| ------------------------------------- | ------------------------------------------------------------------ |
| See what Hooman can do out of the box | [All nine built-in skills](/hooman/guides/skills/#built-in-skills) |
| Find a decision from a past chat      | [Session search](/hooman/guides/tools/#search_sessions)            |
| Save a login or rotate a token        | [Passwords and secrets](/hooman/guides/credentials/)               |
| Check a site or fill a form           | [Browser use](/hooman/guides/browser/)                             |
| Inspect an app or operate a dialog    | [Computer use](/hooman/guides/computer/)                           |

## What's next

- [CLI quickstart](/hooman/quickstart-cli/) — install, first-run setup, and your first `hooman chat` session.
- [Docker](/hooman/guides/docker/) — run the multi-architecture image with persistent configuration and mounted projects.
- [VS Code quickstart](/hooman/quickstart-vscode/) — install the extension and complete setup in the activity bar.
- [CLI reference](/hooman/guides/cli/) — `chat`, `setup`, `exec`, `daemon`, and `/config` in depth.
- [Modes](/hooman/guides/modes/) — Agent, Plan, Ask, and Design.
- [Design mode](/hooman/guides/modes/design/) — HTML artifacts, `DESIGN.md`, preview, and export to PDF, PowerPoint-ready `.pptx`, Figma-ready `.fig` / `.deck`, or Sketch-ready `.sketch`.
- [Configuration](/hooman/guides/configuration/) — `~/.hooman` layout and repo-local overlays.
- [MCP](/hooman/guides/mcp/) — tool servers, OAuth, and event-driven automation.
