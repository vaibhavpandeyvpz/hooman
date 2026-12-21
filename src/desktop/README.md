# Hooman desktop

The Electron app runs one local Hooman ACP child per open project. A separate management process handles setup, global settings, MCP servers and skills. The renderer uses the sandboxed preload bridge. It has no direct Node access.

## Run from source

Use Node.js 24 and npm. Run all commands from the repository root.

```sh
npm ci --allow-remote=all
npm --prefix src/desktop ci
npm run desktop:dev
```

Development builds the root CLI, the Electron main process and preload, and the Vite renderer before opening the window. Re-run the command after changes. The app shares `~/.hooman` with the CLI. Set `HOOMAN_HOME` to an absolute directory before launching to try an independent profile.

A new profile prompts for a provider. Web search is optional and can be enabled in Settings. Local models may download weights on first use. The app reopens the last project, falling back to the home directory. Use the folder button to select another workspace. Opening a project loads its local MCP configuration, so choose trusted folders.

## Verify

```sh
npm run typecheck
npm run build
npm run desktop:typecheck
npm run desktop:build
node --import tsx --test tests/desktop.test.ts
npm run desktop:smoke
```

The smoke test uses Playwright, a temporary profile and a local Ollama stub. It opens two consecutive app windows to check setup, streaming, settings and conversation replay. Use `xvfb-run -a npm run desktop:smoke` on headless Linux. To check a packaged build, pass the absolute executable path after `npm run desktop:smoke --`.

## Package for this machine

```sh
npm run desktop:package
```

This builds the app, stages the CLI and its production dependencies with Node and npm, verifies both child processes, and runs electron-builder. Use the target OS and CPU architecture for each build because the runtime includes native dependencies. Output goes under `src/desktop/release/`. The Windows target is NSIS, macOS builds DMG and ZIP, and Linux builds AppImage and deb. Keep the entire unpacked app directory together if running directly from it.

To check only the runtime after building the desktop app, run `npm run desktop:stage-runtime` followed by `npm run desktop:verify-runtime`. Staging installs the locked production dependencies under `src/desktop/resources/runtime/` and can take several minutes. Installed apps need no separate Hooman or Node installation. Provider services, third-party MCP commands and tools invoked by the agent may have their own prerequisites.
