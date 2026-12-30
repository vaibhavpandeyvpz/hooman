---
title: Plugins
description: Install and manage Agent Plugins with skills, MCP servers, lifecycle hooks and Hooman subagents.
---

A plugin bundles skills, MCP servers and hooks in a directory with a `plugin.json` manifest. Hooman reads [Agent Plugins 1.1.0](https://agent-plugins.org/specification) packages and supports a file extension for [read-only subagents](#hooman-subagents). Install a plugin once for your account or use `--project` to limit it to the current Git checkout.

## Install and inspect

```bash
hooman plugin validate ./my-plugin
hooman plugin install ./my-plugin
hooman plugin list
hooman plugin info demo
```

The source can also be a GitHub `owner/repo` or an HTTPS Git URL. Git installations require Git on PATH and use the repository's default branch. Use `--subdir plugins/demo` for a plugin inside a larger repository. Validation takes a local directory and never starts commands or connects to servers.

Packages containing only skills or subagents are enabled on install. If the package contains `mcp.json` or `hooks.json`, inspect it before running `hooman plugin enable demo`. Only enable plugins you trust. Installed code runs with your account's permissions, without a sandbox. A local MCP server can start when a session opens, before a tool is used. Hook programs can receive prompts, tool inputs and results. A trusted `PreToolUse` handler can satisfy a discretionary approval for a tool call. It cannot override a denial, a mode restriction or a mandatory confirmation.

```bash
hooman plugin enable demo
hooman plugin update demo
hooman plugin disable demo
hooman plugin uninstall demo
```

`--trust` on install or update explicitly accepts executable content for that revision. Updating a changed executable package disables it until you trust the new revision. An already disabled plugin stays disabled on update. Start a new session to pick up changes. In chat, `/plugins` lists installations.

Pass `--project` on each command that targets a project installation, for example `hooman plugin install ./my-plugin --project` and `hooman plugin enable demo --project`. Outside Git, the current directory is the scope. A project installation takes precedence over a global plugin of the same name, even when disabled. The registry is local to your account. Checking out a repository cannot enable a plugin.

## Create a plugin

Create the following two files, then run the install command above. In a new chat, use `/demo-brief` or ask for a brief.

**`my-plugin/plugin.json`**

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
  "name": "demo",
  "displayName": "Brief writer",
  "version": "1.0.0"
}
```

**`my-plugin/skills/brief/SKILL.md`**

```md
---
name: brief
description: Summarize a decision for a project lead.
---

State the decision, the evidence and the next action in three bullets.
```

Hooman discovers immediate child directories under `skills/`. Match the skill's name to its folder. Hooman qualifies skill and server names with the plugin name and shortens or normalizes identifiers when needed. Run `hooman plugin info demo` for their exact names.

### Hooman subagents

To add a specialist, keep the standard `plugin.json` above and add a Markdown file under `com.vaibhavpandey.hooman/agents/`. This directory follows the [Agent Plugins extension rules in section 8](https://agent-plugins.org/specification). No manifest field is required. Other clients can ignore this directory and use the plugin's portable components.

**`my-plugin/com.vaibhavpandey.hooman/agents/finance-controller.md`**

```md
---
name: Finance Controller
description: Reviews financial reports and reconciliation discrepancies.
inherit: false
readOnly: true
---

Check the calculations against the supplied records. List each discrepancy
with the relevant source and flag transactions that need human review.
```

Run `hooman plugin validate ./my-plugin` to check the file. After installation, `hooman plugin info demo` lists the specialist as `demo:finance-controller`. Ask Hooman to delegate a review to that specialist. The agent uses `launch_subagent` with `kind` set to `demo:finance-controller`. The plugin name keeps this ID distinct from built-ins and other plugins.

Use the same four required fields as [built-in definitions](/hooman/guides/tools/#built-in-definitions). Set `inherit` to `true` to include the parent system prompt. Plugin bodies support `{{name}}` for the configured assistant name. Other template expressions stay literal. Specialists share the built-in read-only tool set and respect `tools.subagents.enabled`.

Hooman reads only immediate `.md` files with lowercase kebab-case names. It reports invalid definitions individually and continues to load valid siblings.

### MCP servers

An optional `mcp.json` defines explicit `stdio` or `streamable-http` transports. HTTP is limited to loopback. The [same MCP schema and OAuth extension](/hooman/guides/mcp/) apply to global and project files. Keep credentials out of the package. Plugins cannot resolve Hooman secret references. References in OAuth client credentials cause the server to be skipped. Use `hooman mcp status` and `hooman mcp auth <server>` for supported OAuth connections. MCP tools use the same search, activation and permissions as other Hooman MCP tools.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "docs": {
      "type": "stdio",
      "command": "node",
      "args": ["${PLUGIN_ROOT}/server.mjs"]
    }
  }
}
```

Supply `server.mjs` in the plugin root for this example. Local commands run from the plugin root by default. Use `PLUGIN_DATA` for writable state that must survive updates. Only `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` expand, in stdio arguments, environment values and working directories, and in hook arguments. Command names are bare executables or package paths starting with `./`.

### Portable hooks

A plugin's `hooks.json` uses the [portable hook format](https://agent-plugins.org/specification). The same schema, event inputs and decisions apply to [home and trusted project hooks](/hooman/guides/configuration/hooks/).

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json",
  "hooks": {
    "SessionStart": [{ "command": "node", "args": ["start.mjs"] }]
  }
}
```

**`my-plugin/start.mjs`**

```js
console.log(
  JSON.stringify({ additional_context: "Use concise bullet points." }),
);
```

Each invocation starts a fresh process in the plugin root with one JSON object on stdin. The common fields are `session_id`, `cwd` and `hook_event_name`. Return a single valid JSON result or leave stdout empty for no opinion. The default timeout is 10 seconds. Hooman limits each output stream to 256 KiB.

Hooks receive the MCP SDK's default subprocess environment plus `PLUGIN_ROOT` and `PLUGIN_DATA`. Hooman invokes every enabled handler for the event with the same input. A failed or malformed response contributes no decision by default. See [Hooman extensions](/hooman/guides/configuration/hooks/#hooman-extensions) for timeout and failure settings. Hooman checks each queued user message separately before combining accepted messages for the model. Delegated subagents share tool hooks with the root agent. Session, prompt and stop hooks stay on the root agent.

| Event              | Result                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------- |
| `SessionStart`     | Supply additional context once at the start of a session.                              |
| `UserPromptSubmit` | Add context or deny the submission with a reason.                                      |
| `PreToolUse`       | Allow or deny a call. Denial takes precedence across handlers.                         |
| `PostToolUse`      | Supply context alongside a completed tool result.                                      |
| `Stop`             | Request a continuation with a reason. Hooman allows one consecutive hook continuation. |

## Storage and diagnostics

Hooman stores snapshots, their digests, source revisions and activation state under `$HOOMAN_HOME/plugins` (default `~/.hooman/plugins`). It copies ordinary files, omitting Git metadata and symlinks. Plugin data is retained on uninstall. The original source, shared skill directories and user configuration files are left alone.

Hooman validates against bundled [official schemas](https://agent-plugins.org/schemas/). A bad manifest stops loading. Invalid components and entries are reported and skipped independently. Use `validate` for authoring diagnostics and `info` to check installed files. Hooman loads plugins for chat, exec and first-party VS Code and desktop sessions. Session-only ACP clients and daemon-proxied sessions retain their existing isolation.
