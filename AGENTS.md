# Working on Hooman

Hooman is a local-first coding agent. Desktop, VS Code, the CLI and the JavaScript/TypeScript SDK share a TypeScript runtime. Keep this file concise. Hooman includes it in model prompts.

## Setup

Use Node.js 24 (`.nvmrc`) and npm. Run commands from the repository root. Each package has its own lockfile. Install the root dependencies and those for the surfaces you change. Desktop also needs the VS Code dependencies for the shared webview.

```sh
npm ci --allow-remote=all
npm --prefix src/vscode ci --allow-remote=all
npm --prefix src/desktop ci
npm --prefix docs ci --allow-remote=all
```

Run `npm run dev -- --help` for the source CLI or `node dist/cli.js --help` after building. Root dev, typecheck and build scripts generate the Prisma client. Edit its inputs under `src/core/database/prisma/`. Leave generated output and vendored code alone unless the task specifically targets them.

## Architecture

- **SDK** — `src/sdk/index.ts` defines the API exported by `hoomanjs/sdk`. `src/index.ts` also exposes it from `hoomanjs` alongside lower-level exports such as `createAgent`. Keep both import paths working. Update the SDK guide, examples and consumer tests together.
- **CLI** — `src/cli.ts` handles fast paths for `acp` and `management`. `src/cli/index.ts` registers commands. The Ink interfaces live in `src/chat/`, `src/configure/`, `src/onboarding/` and `src/daemon/`. Bare `hooman` offers setup if the profile has no config.
- **Runtime** — Start with `src/core/index.ts` for bootstrap and `src/core/agent/` for invocation. Models, tools, shell jobs, modes, prompts, approvals, MCP, skills and sessions live under `src/core/`. Use strict NodeNext TypeScript and `.js` specifiers for relative imports in the root package.
- **Clients** — `src/acp/` implements the Agent Client Protocol and `src/desktop/management/` handles management RPC. The Electron app in `src/desktop/` shares SolidJS webview code with `src/vscode/`. Check both clients when changing shared UI or protocols.
- **Docs** — The Astro homepage starts at `docs/src/pages/index.astro`. Starlight guides live under `docs/src/content/docs/`. Check navigation in `docs/astro.config.mjs` when adding pages.

## Runtime contracts

- Keep `src/cli/exec.ts` on the public `exec(prompt, options)` path. It closes the session automatically. Keep terminal interactions in the CLI and `src/exec/`. SDK callers should be able to run without a TTY.
- For multiple turns, use `await create(options)`, then `run()` or `stream()` one turn at a time. Always await `close()` in `finally` or use `await using`. Preserve cancellation and cleanup on error and early stream exit.
- Keep `yolo` off by default, including on resume. Use `approve` for permission decisions. Session extensions include `tools` (via `defineTool` and `z`), `mcpServers`, trusted local `plugins` and inline or file-based `skills`. Keep overrides local to the session.
- Resolve project paths using the session's `cwd` or `getCwd()` from `src/core/utils/cwd-context.ts`. Avoid changing the process working directory. `AGENTS.md` and `DESIGN.md` discovery walks from the Git root down to the working directory. Outside Git it checks only that directory.
- The profile defaults to `~/.hooman`. Use a temporary `HOOMAN_HOME` and project for integration tests. Project overlays in `.hooman/config.json` and `.hooman/mcp.json` go through `src/core/runtime-config.ts`. Preserve project trust checks, including `src/core/mcp/trust.ts`. Never commit credentials or local session data.
- Reserve stdout for protocol messages in `acp` and `management` and for agent output in `exec`. Send progress to stderr. Avoid stray console output in shared code. Ink owns the chat and interactive daemon displays. With `--no-dashboard` or non-TTY stdout, the daemon logs to stderr.
- Prompts and built-in skills ship as runtime assets. Check `scripts/copy-bundled-assets.mjs` when adding files. For design mode, follow `src/core/prompts/modes/design.md` and `src/core/skills/built-in/hooman-design/references/workflow.md`.

## UI conventions

Reuse semantic tokens in `src/core/theme.ts`, `src/vscode/webview/index.css`, `src/desktop/renderer/shell.css` and `docs/src/styles/tokens.css`. Use the theme for Ink colors and host variables for editor surfaces. Keep controls compact, with aligned heights, small corner radii, sentence case and consistent primary, secondary and ghost actions. Open `instructions.md` in the default VS Code editor. Use 1280 × 720 product screenshots with window chrome and a consistent terminal grid.

## Verification

Rebuild each affected package after code changes. Root checks alone do not validate either client or the docs.

- **Root** — Run `npm run typecheck`, `npm run build` and `node dist/cli.js --help`. `npm test` builds the root, discovers the tests under `tests/`, and checks SDK consumer types. For a focused run, use e.g. `node --import tsx --test tests/goal.test.ts`.
- **SDK and exec** — After building the root, run `npm run test:sdk`. It exercises the built SDK and CLI against a local model fixture and checks TypeScript consumers in `tests/sdk.types.mts`.
- **VS Code** — Run `npm --prefix src/vscode run typecheck` and `npm --prefix src/vscode run compile`. Check settings with `node --conditions=browser --import tsx --test tests/vscode-settings.test.ts` and compiled scrolling with `node --test src/vscode/scripts/chat-scroll.test.mjs`. Watch builds use root `dist/cli.js`. Release builds use the staged CLI unless `hooman.acp.command` overrides it. Refresh with `npm --prefix src/vscode run stage:cli` after a root build.
- **Desktop** — Run `npm run desktop:typecheck`, `node --import tsx --test tests/desktop.test.ts` and `npm run desktop:build`. For runtime changes run `npm run desktop:stage-runtime`, `npm run desktop:verify-runtime` and `npm run desktop:smoke`. Prefix the smoke command with `xvfb-run -a` on headless Linux.
- **Docs** — Run `npm --prefix docs run typecheck` and `npm --prefix docs run build`. Preview locally with `npm --prefix docs run dev`.
- **Before every commit** — Run `npm run lint` and `npx prettier . --check` at the root. Append `--end-of-line auto` to Prettier on Windows with Git CRLF conversion. Fix failures and rerun both. Review `git status --short` and `git diff --check`. Keep build artifacts out of Git.

## Releases

Follow `.hooman/skills/bump-and-release/SKILL.md`. Keep root, VS Code and Desktop versions synchronized in all three manifests and lockfiles. Update `src/vscode/CHANGELOG.md` and verify native packages before and after bumping.

- `.github/workflows/ci.yml` checks pushes and pull requests to `main`. A `v*` tag triggers `cd.yml` for platform builds, GitHub Releases, npm and VS Code Marketplace, and `docker.yml` for GHCR.
- `docs.yml` deploys Pages on changes to `docs/**` or the workflow itself on `main`, and supports manual dispatch. `Downloads.astro` reads the root version at build time. After release assets are live, redeploy docs if necessary and verify the public download links.
