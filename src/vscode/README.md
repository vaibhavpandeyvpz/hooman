# Hooman for VS Code

Run a coding agent on your own computer, right beside your code. Ask about a selection, plan a change, run tests and review each edit in VS Code. Local models work without an account or API key.

[Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=VPZ.hoomanjs-vscode) · [VS Code guide](https://vaibhavpandey.com/hooman/guides/vscode/) · [Download Hooman Desktop](https://vaibhavpandey.com/hooman/#download) · [Source code](https://github.com/vaibhavpandeyvpz/hooman)

![Hooman fixing a divide-by-zero bug and running tests alongside the source file in VS Code](https://raw.githubusercontent.com/vaibhavpandeyvpz/hooman/main/docs/public/screenshots/agent-mode.png)

_Sample project with scripted model replies, Medium reasoning and Yolo auto-approval. Hooman applied the edit and ran the tests._

## Quick start

1. Install **Hooman for VS Code** (`VPZ.hoomanjs-vscode`) from Extensions. The Marketplace package includes the Hooman CLI and uses the editor runtime. You don’t need to install Node.js or a separate CLI.
2. Open a project and click **Hooman** in the activity bar. If you already use Hooman Desktop or the CLI on this machine, the panel uses the same `~/.hooman` profile.
3. For a new profile, choose [llama.cpp](https://vaibhavpandey.com/hooman/guides/configuration/models/llama-cpp/) or, on Apple silicon, [MLX](https://vaibhavpandey.com/hooman/guides/configuration/models/mlx/). Choose **Skip web search** to start locally. The first request downloads your selected model. After that, local inference works offline.
4. Select a function in the editor, right-click and choose **Add selection to Hooman chat**. In **Ask** mode, try “Which inputs could cause this function to fail?”
5. Switch to **Agent** and ask “Add a test for the first edge case and run it.” Open a file under **Changes** to inspect the diff, then choose **Keep** or **Undo**.

Leave **Yolo** off to review approval requests. Undoing a file edit cannot reverse shell commands or external actions. Project hooks and MCP servers follow VS Code Workspace Trust.

## Work in the editor

- **Plan** a feature and review the checklist in the plan editor. Select **Build** to start implementation.
- **Review** streaming tool output, inspect background terminals and stop jobs directly from the chat panel. The agent can see unsaved editor changes.
- **Steer** a running task or queue a follow-up. Fork a chat to explore a different approach. **Revert** restores tracked files from an available checkpoint and returns the prompt to the composer.
- **Design** a page, preview it beside the conversation and [export it](https://vaibhavpandey.com/hooman/guides/modes/design/) to Figma, Sketch, PDF or PowerPoint.
- **Switch models** and adjust reasoning in the composer. The footer shows token usage, context and cost when pricing is available. Widen the sidebar to keep the controls on one row.

## Models and privacy

Open **Hooman: Open settings…** from the Command Palette, then choose **Open Hooman configuration**. Use **Models → Providers** to connect [Ollama, a private endpoint or a hosted provider](https://vaibhavpandey.com/hooman/guides/configuration/models/). You can also manage [skills](https://vaibhavpandey.com/hooman/guides/skills/) and [MCP servers](https://vaibhavpandey.com/hooman/guides/mcp/).

Hooman has no telemetry. Hosted models, search and remote tools receive the requests you send to them. Run **Hooman: Manage passwords and secrets** to save credentials in the OS credential store. Use [secret references](https://vaibhavpandey.com/hooman/guides/credentials/) such as `${secret:openai:api-key}` in configuration.

Setup enables [llama.cpp prompt caching](https://vaibhavpandey.com/hooman/guides/configuration/models/llama-cpp/#sessions-and-prompt-caching) in memory and on disk. Set `promptCache` to `false` in the provider options to disable it. [MLX caching](https://vaibhavpandey.com/hooman/guides/configuration/models/mlx/#sessions-and-prompt-caching) uses memory by default. Persistent text snapshots are optional and unencrypted.

## Voice

Use the microphone in a local VS Code window to dictate a task or steer an active turn. Run `/voice test` to check transcription. Setup uses local transcription and Pocket TTS with Alba for spoken replies. The first use downloads the required models.

**Check window sharing before you start.** Foreground details and screenshots are enabled by default while listening. Window titles and images can enter saved conversations and reach the selected model. To exclude them, open **Voice → Window sharing**, turn both options off and restart voice. Stop listening before switching to sensitive material.

Use **Models → Transcription**, **Models → Voice** and **Models → Decisions** to configure speech services and optional voice actions. Remote windows cannot use voice. See the [voice guide](https://vaibhavpandey.com/hooman/guides/voice/) for supported providers, streaming, screen context and privacy controls.

## Commands

Open the Command Palette and type `Hooman` to find these commands.

| Command                                  | Action                                                     |
| ---------------------------------------- | ---------------------------------------------------------- |
| **Hooman: New chat**                     | Start a new conversation in its own tab.                   |
| **Hooman: Open session…**                | Search saved conversations or return to a running session. |
| **Hooman: Open settings…**               | Choose configuration, MCP, skills or instructions.         |
| **Hooman: Manage passwords and secrets** | Open the local vault.                                      |
| **Hooman: Show output channel**          | Check agent startup and connection logs.                   |
| **Hooman: Delete all sessions**          | Remove saved sessions after confirmation.                  |

Use the Explorer or editor context menu to attach files or selected text to the current chat or a new one.

## Extension settings

The Marketplace installs a platform-specific VSIX containing a version-matched Hooman CLI, so the agent starts without downloading a runtime or requiring Node on `PATH`. To use a globally installed binary or a local build instead, set these overrides:

| Setting              | Default               | Purpose                                      |
| -------------------- | --------------------- | -------------------------------------------- |
| `hooman.acp.command` | `""` (bundled CLI)    | Optional executable override for the agent.  |
| `hooman.acp.args`    | `["hoomanjs", "acp"]` | Arguments used only with a command override. |

Example for a locally built CLI

```json
{
  "hooman.acp.command": "node",
  "hooman.acp.args": ["/absolute/path/to/hooman/dist/cli.js", "acp"]
}
```

Provider and model settings live in `~/.hooman/config.json`. Hooman also reads project settings from `.hooman/`. See the [configuration guide](https://vaibhavpandey.com/hooman/guides/configuration/).

## Troubleshooting

- **Nothing happens / the panel says the agent failed to start**: run **Hooman: Show output channel**. It logs the spawned process's stderr and connection activity — check here first.
- **Bundled CLI is missing**: reinstall the Marketplace extension, or set `hooman.acp.command` and `hooman.acp.args` to a local CLI while developing.
- **Wrong or no model** — Check **Models → Providers** and **Models → LLMs** in the Hooman configuration. Start a new chat after saving.

## Development

The extension lives in [`src/vscode/`](https://github.com/vaibhavpandeyvpz/hooman/tree/main/src/vscode) of the Hooman repository as a self-contained sub-package (its own `package.json` and dependencies, excluded from the root build).

```bash
cd src/vscode
npm install
npm run compile    # typecheck + esbuild (extension host) + vite build (webview)
npm run watch      # rebuild all three on save
npm run stage:cli  # copy the built root CLI + installed runtime dependencies
npm run package    # package the extension after staging; CI adds --target <platform>
```

To debug the bundled default, build the root package, run `npm run stage:cli` in `src/vscode/`, then open the repository root in VS Code and press **F5**. Alternatively, set `hooman.acp.command` and `hooman.acp.args` in the Extension Development Host to launch a local CLI directly. The root [`.vscode/launch.json`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/.vscode/launch.json) and [`.vscode/tasks.json`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/.vscode/tasks.json) point at `src/vscode`, so there is no need to open it as a separate workspace.

Architecture in brief: one `hooman acp` process serves the panel for the extension's lifetime, with every chat session multiplexed over it as an ACP session. The extension implements the client-side ACP `fs/*` capabilities against VS Code's workspace APIs (so the agent sees dirty buffers and edits are undo-able) and `terminal/*` via child processes (for byte-accurate output). The panel UI is a SolidJS + Tailwind webview bundled by Vite; the extension host is bundled by esbuild. See the [full VS Code guide](https://vaibhavpandey.com/hooman/guides/vscode/) and [`AGENTS.md`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/AGENTS.md) for the breakdown.

## License

[MIT](https://github.com/vaibhavpandeyvpz/hooman/blob/main/LICENSE) © [Vaibhav Pandey](https://vaibhavpandey.com)
