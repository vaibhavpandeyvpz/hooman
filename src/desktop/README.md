# Hooman Desktop

Run a coding agent on your own computer. Open a project, ask Hooman to fix a bug, inspect the diff and run the tests. Use the built-in terminal and browser to check the result without leaving the app.

**[Download for macOS](https://vaibhavpandey.com/hooman/#macos)** · **[Windows](https://vaibhavpandey.com/hooman/#windows)** · **[Linux](https://vaibhavpandey.com/hooman/#linux)** · [Getting started](https://vaibhavpandey.com/hooman/getting-started/)

Install with [Homebrew, WinGet, Chocolatey or APT](https://vaibhavpandey.com/hooman/getting-started/#desktop-package-managers), or use a download above. Desktop includes the Hooman CLI and its runtime. No separate Node.js installation is required. [GitHub Releases](https://github.com/vaibhavpandeyvpz/hooman/releases/latest) also provides ZIP archives and SHA-256 checksums.

![Hooman Desktop reviewing a change to a trip speed calculation and the test result](../../docs/public/screenshots/desktop.png)

## Your first local task

1. Open Hooman. If you already use the CLI or VS Code extension, Desktop uses the same `~/.hooman` profile.
2. On first setup, choose [llama.cpp](https://vaibhavpandey.com/hooman/guides/configuration/models/llama-cpp/) or [MLX](https://vaibhavpandey.com/hooman/guides/configuration/models/mlx/) on Apple silicon. Choose **Skip web search** for local work. Local models need no account or API key.
3. Use the folder button to open a repository. Choose **Continue without trust** to keep its hooks, MCP servers and saved approvals inactive. Desktop remembers your choice. After reviewing the project, use `/trust` and start a new chat to enable them.
4. In **Ask** mode, try “How is this app started and where are its tests?” The first request downloads the model. Once cached, local inference works offline.
5. Switch to **Agent** and try “Add a regression test for an empty input and run it.” Review the command output and file diff before choosing **Keep** or **Undo**.

Hooman has no telemetry. If you [connect a hosted provider](https://vaibhavpandey.com/hooman/guides/configuration/models/), enable web search or use a remote tool, that service receives the requests you send to it.

## Desktop controls

### Navigate and review

Use Ctrl+K to search chat titles, open projects and commands. Navigate results with the arrow keys and press Enter to open a result. Use Ctrl+F to find visible text within the current chat. Enter and Shift+Enter step through matches. Ctrl+L focuses the composer. Prompt suggestions fill in a draft you can edit before sending.

Once a chat has two prompts, use the numbered list button to filter prompts and jump to an earlier turn. Use the actions under a prompt to copy its text or append it to your draft. Code blocks have copy and line wrap controls. Expand a tool call to inspect and copy its input or output.

While the window is unfocused, Hooman sends system notifications for completed turns, questions and approvals. Click a notification to return to its chat and review any pending request. The notification contains no prompt text or tool arguments. Delivery depends on your operating system's notification settings.

### Attach files and enter secrets

Use the paperclip to attach files and the folder icon beside it to attach directories. You can also drop files or folders onto the composer or paste an image. When Hooman requests a secret, a masked field replaces the composer for that chat. Save to vault submits the value to the local credential store. Escape dismisses the request. Switching chats clears the password field and preserves the ordinary draft.

### Browser and terminal

Use the globe in the chat toolbar to open the browser. Enter an HTTP or HTTPS URL, or a local address such as `localhost:3000`. Back, forward, reload and expand are in the browser toolbar. The globe hides the page without closing it. The close button discards the page and its temporary session.

Design previews open in this pane and refresh when files change. Each chat has its own isolated browser. A preview can navigate only within its local origin. Typing a different origin into the address bar opens a fresh browser session. Pages have no Hooman bridge or Node access. Pop-ups, downloads and permission requests are blocked. Closing a chat closes its browser.

Use the terminal icon or **Ctrl + backtick** (**Command + backtick** on macOS) to open a shell in the active project. The + button creates another terminal. Drag the upper edge to resize, and use the magnifier to search scrollback. Enter and Shift+Enter move between matches. Hide keeps commands running. The trash button ends the selected shell. Closing a project ends its terminals.

On Windows, the terminal uses PowerShell 7 from Program Files if installed and falls back to Windows PowerShell. On macOS and Linux it uses your default shell. Commands run with your normal user permissions. Input and output stay separate from chat and agent jobs.

### Shortcuts and sessions

Use Ctrl+O to open a folder, Ctrl+N for a chat, Ctrl+H for history, Ctrl+W to close a tab, Ctrl+B to toggle the sidebar and Ctrl+, for settings. Ctrl+1 through Ctrl+9 select a tab. On macOS use Command. Ctrl+Tab and Ctrl+Shift+Tab cycle through tabs. Ctrl+/ shows shortcuts. Resize the sidebar by dragging its edge or focusing the divider and pressing an arrow key. Double-click to reset its width. The sidebar remembers its width and appearance preferences locally.

Right-click a tab or history row to rename, pin, archive or delete a session. The fork button in the chat toolbar creates an independent copy of the active conversation. Ctrl+I toggles the activity panel with session details, file changes, tool calls and background jobs. On narrow windows, Escape returns to the conversation. Type `/` to browse commands or `/help` for composer shortcuts. Use `/status`, `/tools` and `/tasks` to open a panel directly. Commands such as `/mode ask` and `/model <name>` apply to the current tab.

Settings and MCP support both the global profile and the active project's `.hooman` directory. Start a new chat to pick up configuration changes. The vault uses the bundled CLI and the system clipboard. Turn revert is available for turns run since opening the chat. It restores tracked edits when the files still match and cannot undo shell commands or external actions.

## Development

The Electron app runs one local Hooman ACP child per open project. It shares its SolidJS views, settings editor and vault operations with the VS Code extension. The management process handles setup and skills. Settings and MCP documents are managed by Electron's main process. The renderer uses the sandboxed preload bridge. It has no direct Node access.

### Run from source

Use Node.js 24 and npm. Run all commands from the repository root.

```sh
npm ci --allow-remote=all
npm --prefix src/vscode ci --allow-remote=all
npm --prefix src/desktop ci
npm run desktop:dev
```

Development builds the root CLI, the Electron main process and preload, and the Vite renderer before opening the window. Re-run the command after changes. The app shares `~/.hooman` with the CLI. Set `HOOMAN_HOME` to an absolute directory before launching to try an independent profile.

### Verify

```sh
npm run typecheck
npm run build
npm run desktop:typecheck
npm run desktop:build
node --import tsx --test tests/desktop.test.ts
npm run desktop:smoke
```

The smoke test uses Playwright, a temporary profile and a local Ollama stub. It opens two consecutive app windows to check setup, streaming, queue editing, fork, history, settings and conversation replay in both light and dark themes. Use `xvfb-run -a npm run desktop:smoke` on headless Linux. To check a packaged build, pass the absolute executable path after `npm run desktop:smoke --`.

### Package for this machine

```sh
npm run desktop:package
```

This builds the app, stages the CLI and its production dependencies with Node and npm, verifies both child processes, and runs electron-builder. Use the target OS and CPU architecture for each build because the runtime includes native dependencies. Output goes under `src/desktop/release/`. The Windows target is NSIS, macOS builds DMG and ZIP, and Linux builds AppImage and deb. Keep the entire unpacked app directory together if running directly from it.

On Linux, the release workflow repackages the Electron AppImage with a static runtime and embeds the GitHub release location for [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate). To reproduce that step from the repository root after packaging with the release naming pattern, run `bash .github/scripts/package-appimage.sh "$(node -p 'require("./package.json").version')"`. Publish the resulting `.AppImage` and `.AppImage.zsync` together for each architecture.

To check only the runtime after building the desktop app, run `npm run desktop:stage-runtime` followed by `npm run desktop:verify-runtime`. Staging bundles the CLI from the root install into `src/desktop/resources/runtime/` alongside Node and npm. Tagged builds reuse the same CLI bundle in all three distributions. Installed apps need no separate Hooman or Node installation. Provider services, third-party MCP commands and tools invoked by the agent may have their own prerequisites.

## License

[MIT](../../LICENSE) · [Hooman documentation](https://vaibhavpandey.com/hooman/getting-started/) · [VS Code extension](../vscode/README.md)
