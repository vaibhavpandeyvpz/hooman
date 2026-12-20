---
title: Getting Started
description: Install the full-stack Hooman agent — CLI or VS Code — local-first, BYOK, MIT licensed.
---

Hooman is the **full-stack open-source agentic ecosystem**: CLI, VS Code, ACP, daemon channels, and Design mode on one local-first runtime. Built with TypeScript, the [Strands Agents SDK](https://www.npmjs.com/package/@strands-agents/sdk), and [Ink](https://github.com/vadimdemedes/ink).

Hooman shares home configuration across surfaces, stores sessions per project and uses the OS credential store for [secrets and the password encryption key](/hooman/guides/credentials/). **No account. No telemetry.** MIT licensed — BYOK, custom inference endpoints, or fully offline with llama.cpp / MLX.

In the terminal or a local VS Code window, try [voice chat](/hooman/guides/voice/) to start a task or correct one while it runs. Setup configures audio.cpp with Cohere Transcribe 2.0 Nano for transcription and Pocket TTS with Alba for spoken replies. The CLI and VS Code show download progress when you first use voice.

## Pick your path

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
