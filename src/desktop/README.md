# Hooman desktop

The Electron app runs one local Hooman ACP child per open project. It shares its SolidJS views, settings editor and vault operations with the VS Code extension. The management process handles setup and skills. Settings and MCP documents are managed by Electron's main process. The renderer uses the sandboxed preload bridge. It has no direct Node access.

## Run from source

Use Node.js 24 and npm. Run all commands from the repository root.

```sh
npm ci --allow-remote=all
npm --prefix src/vscode ci --allow-remote=all
npm --prefix src/desktop ci
npm run desktop:dev
```

Development builds the root CLI, the Electron main process and preload, and the Vite renderer before opening the window. Re-run the command after changes. The app shares `~/.hooman` with the CLI. Set `HOOMAN_HOME` to an absolute directory before launching to try an independent profile.

A new profile prompts for a provider. Choose a search provider or skip search and configure it later in Settings. Local models may download weights on first use. The app reopens the last project, falling back to the home directory. Use the folder button to select another workspace. Before the first new chat in a project, Desktop asks whether to trust its hooks and MCP servers. Choose **Continue without trust** to keep them inactive. Desktop remembers your choice across restarts. After reviewing the project, use `/trust` in chat and start a new chat to enable them.

## Desktop controls

Use Ctrl+K to search chat titles, open projects and commands. Navigate results with the arrow keys and press Enter to open a result. Use Ctrl+F to find visible text within the current chat. Enter and Shift+Enter step through matches. Ctrl+L focuses the composer. Prompt suggestions fill in a draft you can edit before sending.

Once a chat has two prompts, use the numbered list button to filter prompts and jump to an earlier turn. Use the actions under a prompt to copy its text or append it to your draft. Code blocks have copy and line wrap controls. Expand a tool call to inspect and copy its input or output.

While the window is unfocused, Hooman sends system notifications for completed turns, questions and approvals. Click a notification to return to its chat and review any pending request. The notification contains no prompt text or tool arguments. Delivery depends on your operating system's notification settings.

Use the paperclip to attach files and the folder icon beside it to attach directories. You can also drop files or folders onto the composer or paste an image. When Hooman requests a secret, a masked field replaces the composer for that chat. Save to vault submits the value to the local credential store. Escape dismisses the request. Switching chats clears the password field and preserves the ordinary draft.

Use the globe in the chat toolbar to open the browser. Enter an HTTP or HTTPS URL, or a local address such as `localhost:3000`. Back, forward, reload and expand are in the browser toolbar. The globe hides the page without closing it. The close button discards the page and its temporary session.

Design previews open in this pane and refresh when files change. Each chat has its own isolated browser. A preview can navigate only within its local origin. Typing a different origin into the address bar opens a fresh browser session. Pages have no Hooman bridge or Node access. Pop-ups, downloads and permission requests are blocked. Closing a chat closes its browser.

Use the terminal icon or **Ctrl + backtick** (**Command + backtick** on macOS) to open a shell in the active project. The + button creates another terminal. Drag the upper edge to resize, and use the magnifier to search scrollback. Enter and Shift+Enter move between matches. Hide keeps commands running. The trash button ends the selected shell. Closing a project ends its terminals.

On Windows, the terminal uses PowerShell 7 from Program Files if installed and falls back to Windows PowerShell. On macOS and Linux it uses your default shell. Commands run with your normal user permissions. Input and output stay separate from chat and agent jobs.

Use Ctrl+O to open a folder, Ctrl+N for a chat, Ctrl+H for history, Ctrl+W to close a tab, Ctrl+B to toggle the sidebar and Ctrl+, for settings. Ctrl+1 through Ctrl+9 select a tab. On macOS use Command. Ctrl+Tab and Ctrl+Shift+Tab cycle through tabs. Ctrl+/ shows shortcuts. Resize the sidebar by dragging its edge or focusing the divider and pressing an arrow key. Double-click to reset its width. The sidebar remembers its width and appearance preferences locally.

Right-click a tab or history row to rename, pin, archive or delete a session. The fork button in the chat toolbar creates an independent copy of the active conversation. Ctrl+I toggles the activity panel with session details, file changes, tool calls and background jobs. On narrow windows, Escape returns to the conversation. Type `/` to browse commands or `/help` for composer shortcuts. Use `/status`, `/tools` and `/tasks` to open a panel directly. Commands such as `/mode ask` and `/model <name>` apply to the current tab.

Settings and MCP support both the global profile and the active project's .hooman directory. Start a new chat to pick up configuration changes. The vault uses the bundled CLI and the system clipboard. Turn revert is available for turns run since opening the chat. It restores tracked edits when the files still match and cannot undo shell commands or external actions.

## Verify

```sh
npm run typecheck
npm run build
npm run desktop:typecheck
npm run desktop:build
node --import tsx --test tests/desktop.test.ts
npm run desktop:smoke
```

The smoke test uses Playwright, a temporary profile and a local Ollama stub. It opens two consecutive app windows to check setup, streaming, queue editing, fork, history, settings and conversation replay in both light and dark themes. Use `xvfb-run -a npm run desktop:smoke` on headless Linux. To check a packaged build, pass the absolute executable path after `npm run desktop:smoke --`.

## Download a release

Each `v*` release includes standalone desktop packages on [GitHub Releases](https://github.com/vaibhavpandeyvpz/hooman/releases). Choose `darwin-arm64` or `darwin-x64` for macOS (DMG or ZIP), `linux-arm64` or `linux-x64` for Linux (AppImage or deb), or `win32-x64` for Windows (EXE). Each package has a matching SHA-256 checksum file.

## Package for this machine

```sh
npm run desktop:package
```

This builds the app, stages the CLI and its production dependencies with Node and npm, verifies both child processes, and runs electron-builder. Use the target OS and CPU architecture for each build because the runtime includes native dependencies. Output goes under `src/desktop/release/`. The Windows target is NSIS, macOS builds DMG and ZIP, and Linux builds AppImage and deb. Keep the entire unpacked app directory together if running directly from it.

To check only the runtime after building the desktop app, run `npm run desktop:stage-runtime` followed by `npm run desktop:verify-runtime`. Staging bundles the CLI from the root install into `src/desktop/resources/runtime/` alongside Node and npm. Tagged builds reuse the same CLI bundle in all three distributions. Installed apps need no separate Hooman or Node installation. Provider services, third-party MCP commands and tools invoked by the agent may have their own prerequisites.
