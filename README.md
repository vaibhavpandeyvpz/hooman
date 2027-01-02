<div align="center">
  <img src="docs/src/assets/logo.svg" alt="" width="84" />
  <h1>Hooman</h1>
  <p><strong>Your coding agent. Your hardware.</strong></p>
  <p>Run AI models on your computer to edit code, run tests and review changes.<br />
  Use the desktop app or embed Hooman in JavaScript and TypeScript.<br />
  Open source under MIT. Local models need no account or API key.</p>
  <p>
    <strong><a href="https://vaibhavpandey.com/hooman/#download">Download Hooman Desktop</a></strong> ·
    <a href="https://vaibhavpandey.com/hooman/getting-started/">Getting started</a> ·
    <a href="https://vaibhavpandey.com/hooman/privacy/">Privacy</a> ·
    <a href="https://marketplace.visualstudio.com/items?itemName=VPZ.hoomanjs-vscode">VS Code</a> ·
    <a href="#terminal">Terminal</a> ·
    <a href="#agent-sdk">Agent SDK</a>
  </p>
</div>

## Download Hooman Desktop

Choose the installer for your computer. Desktop includes the Hooman CLI and its runtime, so you can start without a separate Node.js installation.

| Platform | Direct download                                                             | Install with a package manager                                                                                                                   |
| -------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| macOS    | [Apple silicon or Intel (.dmg)](https://vaibhavpandey.com/hooman/#macos)    | `brew install --cask vaibhavpandeyvpz/tap/hooman`                                                                                                |
| Windows  | [x64 (.exe)](https://vaibhavpandey.com/hooman/#windows)                     | `winget install --exact --id VaibhavPandey.Hooman` or `choco install hooman`                                                                     |
| Linux    | [x64 or ARM64 (.AppImage or .deb)](https://vaibhavpandey.com/hooman/#linux) | [Add the signed APT repository](https://vaibhavpandey.com/hooman/getting-started/#debian-and-ubuntu), then run `sudo apt install hooman-desktop` |

[All releases, ZIP archives and SHA-256 checksums](https://github.com/vaibhavpandeyvpz/hooman/releases/latest)

![Hooman Desktop showing a change to speed.mjs, a test run and the option to keep or undo the edit](docs/public/screenshots/desktop.png)

## Try your first local task

1. Open Hooman Desktop and select [llama.cpp](https://vaibhavpandey.com/hooman/guides/configuration/models/llama-cpp/) or, on Apple silicon, [MLX](https://vaibhavpandey.com/hooman/guides/configuration/models/mlx/). Choose **Skip web search** for a local-only start.
2. Open a project with the folder button. Choose **Gemma 4 E2B** or **Qwen3.5 2B**. The first request downloads the model from Hugging Face. Once cached, local inference works offline.
3. In **Ask** mode, try “Where are the tests for this project, and how do I run just one?”
4. Switch to **Agent** mode and try “Find an edge case the tests miss. Add a test for it, run it and show me the diff.” Review the commands and keep or undo the file changes.

Configuration and sessions live under `~/.hooman`. Hooman uses the OS credential store for named secrets and the password encryption key. You can also [connect Ollama, a private endpoint or a hosted provider](https://vaibhavpandey.com/hooman/guides/configuration/models/). Hosted inference, web search and remote tools send requests to the services you choose.

## Agent SDK

Build a code review tool, a project assistant or a test runner with the same local models as Hooman Desktop. Install `hoomanjs` in a Node.js 24+ project with `npm install hoomanjs`. If you haven’t chosen a model yet, run `npx hooman setup`.

Save this as `review.mjs` and run `node review.mjs` in your project.

```js
import { exec } from "hoomanjs/sdk";

const { text } = await exec("How do I run the tests in this project?", {
  mode: "ask",
});
console.log(text);
```

Use `create()` for follow-up questions, streamed responses and custom tools. Hooman declines requests that need approval unless you supply an approval callback. [Read the SDK guide](https://vaibhavpandey.com/hooman/guides/sdk/).

## Other ways to run Hooman

### VS Code and Zed

Install [Hooman for VS Code](https://marketplace.visualstudio.com/items?itemName=VPZ.hoomanjs-vscode) and open the Hooman panel in the activity bar. The extension includes the CLI. For Zed or another [ACP client](https://vaibhavpandey.com/hooman/guides/acp/), configure `hooman acp` as the agent command.

### Terminal

With Node.js 24 or newer, try Hooman without installing it globally.

```sh
npx hoomanjs
```

Install globally to use `hooman` from any project. Here’s how to run a single task after setup.

```sh
npm install -g hoomanjs
hooman setup
hooman exec "Find the test command for this repository and explain what it covers."
```

Run `hooman` for interactive chat. See the [CLI quickstart](https://vaibhavpandey.com/hooman/quickstart-cli/) for macOS, Linux, Windows and Bun installers, or [run with Docker](https://vaibhavpandey.com/hooman/guides/docker/).

## Explore more workflows

- [Plan a feature](https://vaibhavpandey.com/hooman/guides/modes/plan/) and review the checklist before starting implementation.
- [Design a page or presentation](https://vaibhavpandey.com/hooman/guides/modes/design/), preview the HTML and export to Figma, Sketch, PDF or PowerPoint.
- [Dictate a request](https://vaibhavpandey.com/hooman/guides/voice/), [test a page in a browser](https://vaibhavpandey.com/hooman/guides/browser/) or [work in a desktop app](https://vaibhavpandey.com/hooman/guides/computer/).
- Add [skills](https://vaibhavpandey.com/hooman/guides/skills/), [plugins](https://vaibhavpandey.com/hooman/guides/plugins/) and [MCP tools](https://vaibhavpandey.com/hooman/guides/mcp/), or run `hooman daemon` for [channel automation](https://vaibhavpandey.com/hooman/guides/mcp/channels/).

## Development

Use Node.js 24 and npm from the repository root.

```sh
npm ci
npm run dev -- --help
npm run lint
npm run typecheck
npm run build
```

To run the desktop app from source, also install the editor and desktop dependencies.

```sh
npm --prefix src/vscode ci
npm --prefix src/desktop ci
npm run desktop:dev
```

See the [contributor notes](AGENTS.md), [desktop development guide](src/desktop/README.md) and [release workflow](https://vaibhavpandey.com/hooman/development/). For a web interface, see [Zero](https://github.com/vaibhavpandeyvpz/zero).

## License

[MIT](LICENSE) · Built by [Vaibhav Pandey](https://vaibhavpandey.com/) · [GitHub](https://github.com/vaibhavpandeyvpz) · [LinkedIn](https://www.linkedin.com/in/vaibhavpandeyvpz/)
