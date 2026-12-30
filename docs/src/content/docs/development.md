---
title: Development
description: Repository layout, build/typecheck commands, and the release workflow.
---

## Repository layout

| Path                              | Purpose                                                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/cli.ts`                      | CLI entrypoint (Commander + Ink). Compiles to `dist/cli.js`, exposed as the `hooman` bin.                                                             |
| `src/index.ts`                    | Root exports for the SDK and lower-level library API.                                                                                                 |
| `src/sdk/`                        | Public `hoomanjs/sdk` session API used by `hooman exec`.                                                                                              |
| `src/core/`                       | Core configuration, memory, state, context, and skills registry.                                                                                      |
| `src/core/agent/`                 | Agent bootstrap and invocation loop.                                                                                                                  |
| `src/core/tools/`                 | Built-in tool definitions (filesystem, web_search, fetch, design export/preview, etc.).                                                               |
| `src/core/utils/export-*.ts`      | Design delivery export (PDF / PowerPoint-ready `.pptx` / Figma-ready `.fig` / `.deck` / Sketch-ready `.sketch`).                                      |
| `src/core/shell/`                 | Shell tool plus background job manager (`shell` / `shell_output` / `shell_stop`).                                                                     |
| `src/core/modes/`                 | Session mode logic (`agent`, `ask`, `plan`, `design`).                                                                                                |
| `src/core/mcp/`                   | MCP client configuration, connection, OAuth auth, and tool bridging.                                                                                  |
| `src/core/approvals/`             | Tool-call approval system for `exec`, `chat`, and `daemon`.                                                                                           |
| `src/core/subagents/`             | `launch_subagent` orchestration utilities.                                                                                                            |
| `src/chat/`                       | Interactive `chat` TUI (Ink/React components).                                                                                                        |
| `src/onboarding/`                 | Ink first-run `setup` wizard (shared logic in `src/core/utils/onboarding-config.ts`).                                                                 |
| `src/configure/`                  | Ink-based configuration workflow.                                                                                                                     |
| `src/exec/`                       | One-shot `exec` command approval handling.                                                                                                            |
| `src/daemon/`                     | MCP channel-driven `daemon` command: ACP client/session pool over one `hooman acp` subprocess, plus its local MCP tool proxy (`src/daemon/mcproxy/`). |
| `src/acp/`                        | Agent Client Protocol (ACP) stdio server.                                                                                                             |
| `src/vscode/`                     | Self-contained [VS Code extension](/hooman/guides/vscode/) sub-package — own `package.json`/`tsconfig.json`, excluded from the root build.            |
| `docs/`                           | This site — an Astro + Starlight sub-package, deployed to GitHub Pages.                                                                               |
| `scripts/copy-bundled-assets.mjs` | Post-build step that copies Markdown skill/prompt assets into `dist/`.                                                                                |
| `install.sh` / `install.ps1`      | End-user installers (Bun + global `hoomanjs`); run via raw GitHub URLs.                                                                               |

## Build and run

Install dependencies:

```bash
npm install
```

Run the CLI in development (uses `tsx`):

```bash
npm run dev -- --help
npm run dev -- exec "your prompt"
npm run dev -- chat
```

Build for release:

```bash
npm run build   # tsc + copy bundled assets to dist/
npm run start   # node dist/cli.js
```

Other useful scripts:

```bash
npm run typecheck   # tsc --noEmit
npm run clean       # rm -rf dist
npm link            # link `hooman` CLI locally
```

After making any code change, run both verification steps:

```bash
npm run typecheck
npm run build
```

After building, run `npm run test:sdk`. It checks the package exports, the compiled CLI and a strict TypeScript consumer. The integration tests use a temporary profile and a local HTTP fixture. Run `node dist/cli.js --help` to inspect the built CLI.

## This site

The `docs/` sub-package is Astro + Starlight, isolated from the root build the same way `src/vscode/` is.

```bash
cd docs
npm install
npm run dev     # local preview
npm run build   # -> docs/dist/
```

It's deployed to GitHub Pages by `.github/workflows/docs.yml` on pushes to `main` that touch `docs/**`.

## Continuous integration

The CI workflow runs on pushes and pull requests to `main`. It builds the root package, runs the SDK tests, checks ESLint and Prettier, and verifies the desktop and VS Code clients.

## Release workflow

Push a `v*` tag with matching root and VS Code package versions to trigger `.github/workflows/cd.yml`. Manual dispatch is also available.

1. The platform matrix builds and verifies CLI tarballs and VSIX packages for `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64` and `win32-x64`.
2. Only after **every platform succeeds**, three jobs run in parallel. They create the GitHub release with CLI tarballs and checksums, publish npm with provenance and publish the VSIX packages to the Visual Studio Marketplace.

Docs are separate: `.github/workflows/docs.yml` deploys from pushes to `main` that touch `docs/**` (and manual dispatch). It does not publish packages.
