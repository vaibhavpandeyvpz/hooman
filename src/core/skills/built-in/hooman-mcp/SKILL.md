---
name: hooman-mcp
description: Read and update ~/.hooman/mcp.json. Use when the user asks to list, add, update, remove, or configure MCP servers for this agent — stdio commands, streamable-http or SSE URLs, env vars, and auth headers. For event-driven channel servers (cron, Slack, Telegram, WhatsApp, Jira) use hooman-channels instead; for config.json settings use hooman-config.
---

# MCP server configuration

Project `.hooman/mcp.json` files only load in trusted projects. Leave the trust decision to the user. They can use `/trust` in terminal chat or Desktop, `hooman project trust` in a shell, or Workspace Trust in VS Code. Start a new session or restart the daemon after granting trust.

Use this skill when the user asks you to inspect or change the agent's MCP server configuration.

Prefer `${secret:service:name}` in credential fields. Type the reference directly or use **Copy reference** in VS Code. Never use `secret get` to populate config. Verify the destination and preserve existing references. Keep values out of chat, logs, URLs and arguments. Use references in MCP `env` and `headers` values or `clientId` and `clientSecret` under `extensions["com.vaibhavpandey.hooman"].oauth`. For example, `"Authorization": "Bearer ${secret:demo:token}"`.

In plugin `mcp.json` files, put secret-bearing `env` (stdio), `headers` (Streamable HTTP) or `oauth` under `extensions["com.vaibhavpandey.hooman"]` on the server. Portable plugin `env` and `headers` keep secret references literal. Never embed credentials in a plugin.

## Source Of Truth

- MCP server settings are stored in `~/.hooman/mcp.json`: the only top-level keys are `$schema` and `mcpServers`. Every server needs an explicit `type`. Preserve other extension data when editing.
- Minimal valid file: `{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{}}`.

## Read/Write Rules

1. Read `~/.hooman/mcp.json` before changing it. If it does not exist, create it with `{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{}}`.
2. Preserve existing servers unless the user explicitly asks to replace or delete them.
3. Make the smallest JSON edit needed: add, update, or remove one server entry. Keep JSON valid; comments are not supported.
4. Treat `env` and `headers` as potentially secret-bearing maps. Do not expose or rewrite secrets unnecessarily.
5. Use stable, descriptive server names such as `filesystem`, `slack`, `jira`, or `github`.
6. Any change to `mcp.json` requires restarting the agent session before MCP server tools or instructions change.

## Transports

Supported `type` values: `"stdio"`, `"streamable-http"`, `"sse"`.

### Stdio (local subprocess servers)

Required: `type: "stdio"` and `command` (e.g. `npx`, `node`, `python`, `uvx`, or an absolute binary path). Optional: `args` (string array), `env` (string map), `cwd` (path starting with `./` relative to Hooman’s working directory). Never set `PLUGIN_ROOT` or `PLUGIN_DATA` in `env`.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "filesystem": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      "env": {
        "TOKEN": "${secret:demo:token}"
      },
      "cwd": "./"
    }
  }
}
```

### Streamable HTTP (modern remote servers)

Required: `type: "streamable-http"` and `url` (HTTPS or loopback HTTP without credentials or fragment). Optional: `headers` (string map).

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "remote": {
      "type": "streamable-http",
      "url": "https://example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${secret:demo:token}"
      }
    }
  }
}
```

### SSE (legacy remote servers)

Same shape as `streamable-http` but with `type: "sse"`. Use only for legacy remote MCP servers that still require SSE.

## Common Edits

- Add a server by inserting a new entry under `mcpServers`.
- Update a server by replacing only that server's object (e.g. adding a key to its `env`).
- Delete a server by removing its key from `mcpServers`.

## Notes

- Prefer `streamable-http` over `sse` for remote servers unless the user specifically needs SSE.
- For bearer tokens, use `headers.Authorization`; for local subprocess secrets, use `env`.
- If a server package's README gives a specific JSON block, adapt it into the `mcpServers` object and preserve the required command, args, env, URL, and headers.

## CLI Commands

The CLI provides `mcp` subcommands for OAuth-related maintenance of servers already defined in `~/.hooman/mcp.json`. These only apply to remote (`streamable-http`/`sse`) servers configured with OAuth — they do not add, remove, or edit server entries (that's a direct `mcp.json` edit, per above).

```bash
hooman mcp auth <server> # OAuth login for a configured MCP server
hooman mcp logout <server> # Clear stored OAuth credentials (defaults to scope "all")
hooman mcp logout <server> --scope all # Clear discovery, client registration, and tokens
hooman mcp logout <server> --scope client # Clear only the registered OAuth client
hooman mcp logout <server> --scope tokens # Clear only the stored access/refresh tokens
hooman mcp logout <server> --scope discovery # Clear only cached OAuth server metadata
hooman mcp status # Show OAuth status for all configured MCP servers
```

- `<server>` must match a key under `mcpServers` in `mcp.json`.
- `hooman mcp auth` starts the OAuth flow (opening a local callback server as needed) and stores credentials in `~/.hooman/mcp-oauth.json`.
- `hooman mcp logout` clears stored OAuth state without touching `mcp.json`; use it before re-authenticating with different credentials or when decommissioning a server.
- `hooman mcp status` reports each server's OAuth state (e.g. authenticated, expired, not authenticated) without making network calls to the server itself beyond what's needed to read stored state.
- These commands operate on the home config (`~/.hooman/mcp.json`) only, not repo-local `.hooman/mcp.json` overlays.
