---
title: Overview
description: MCP server types, instructions, and OAuth (DCR/CIMD) for Hooman's MCP client.
---

Hooman connects to Model Context Protocol (MCP) servers for on-demand tools, and to servers that advertise the experimental `hooman/channel` capability for event-driven automation via `hooman daemon` — see [Channels](/hooman/guides/mcp/channels/).

When an MCP server exposes a large tool surface, Hooman keeps those MCP tools hidden by default to save context. The agent can discover them with `search_tools` and expose selected ones with `activate_tools`. Built-in Hooman tools remain available directly; the discovery/activation flow only applies to MCP-discovered tools.

Global, project and [plugin](/hooman/guides/plugins/#mcp-servers) files use the [Agent Plugins MCP schema](https://agent-plugins.org/schemas/1.1.0/mcp.schema.json). Every file requires the exact `$schema` below and an `mcpServers` object. Every server requires an explicit `type`. Hooman rejects invalid global and project files. For plugins, an invalid top level disables the plugin’s MCP configuration. If an individual server is invalid, Hooman skips that server and loads the others.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {}
}
```

**Project servers require [project trust](/hooman/guides/configuration/hooks/#trust-a-project).** You can inspect and edit an inactive project file in settings. Hooman skips it during discovery, testing and authentication, including when you specify `--file`. After reviewing the project, use `/trust` in terminal chat or Desktop, or run `hooman project trust`. In VS Code, use Workspace Trust. Start a new session or restart the daemon to pick up the change.

In trusted projects, project-local `.hooman/mcp.json` files are merged on top of `~/.hooman/mcp.json` from git root to the current directory. On name conflicts, the nearest `mcpServers.<name>` entry wins — see [repo-local overlays](/hooman/guides/configuration/#repo-local-runtime-overlays).

Use [credential references](/hooman/guides/credentials/#use-secrets-in-configuration) such as `${secret:openai:api-key}` to keep values in the OS credential store. Create the matching entry with `hooman secret create openai:api-key` or use **Copy reference** in VS Code. In global and project files, references work in stdio `env`, HTTP and SSE `headers`, and the `clientId` and `clientSecret` fields under `extensions["com.vaibhavpandey.hooman"].oauth`. In [plugin MCP files](/hooman/guides/plugins/#mcp-credentials), put secret-bearing `env` or `headers` maps inside `extensions["com.vaibhavpandey.hooman"]`. OAuth uses the same extension fields in all three locations. Review project overrides and plugin destinations before connecting.

## Server types

### stdio

In global and project files, omit `cwd` or use a path starting with `./` relative to Hooman’s working directory. Only plugins can use `${PLUGIN_ROOT}` or `${PLUGIN_DATA}` as their working directory. The environment keys `PLUGIN_ROOT` and `PLUGIN_DATA` are reserved.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "filesystem": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      "env": { "EXAMPLE": "1" },
      "cwd": "./"
    }
  }
}
```

### streamable-http

Both remote transports require HTTPS except on loopback. URLs must omit credentials and fragments. Header names must be unique regardless of case.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "remote": {
      "type": "streamable-http",
      "url": "https://example.com/mcp",
      "headers": { "Authorization": "Bearer ${secret:demo:token}" }
    }
  }
}
```

### sse

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "legacy": {
      "type": "sse",
      "url": "https://example.com/sse",
      "headers": { "Authorization": "Bearer ${secret:demo:token}" }
    }
  }
}
```

## OAuth

Put per-server OAuth settings in `extensions["com.vaibhavpandey.hooman"].oauth`. Hooman preserves other extension namespaces on edit. Hooman supports Dynamic Client Registration and Client ID Metadata Documents in addition to static clients.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "linear": {
      "type": "streamable-http",
      "url": "https://example.com/mcp",
      "extensions": {
        "com.vaibhavpandey.hooman": {
          "oauth": {
            "enabled": true,
            "clientId": "optional-pre-registered-client",
            "scopes": ["read", "write"],
            "callbackPort": 19876
          }
        }
      }
    }
  }
}
```

### How the client identity is established

When authorizing a remote server, the MCP SDK needs a `client_id`. Hooman resolves one in this order:

1. **Pre-registered client** — if `oauth.clientId` (and optionally `clientSecret`) is set, it's used as-is and no registration happens.
2. **Dynamic Client Registration (DCR)** — if the auth server advertises a `registration_endpoint`, Hooman registers a client on the fly. The redirect URI it registers is reused on later authorizations (persisted in `~/.hooman/mcp-oauth.json`), so keep it stable — set `oauth.callbackPort` or `oauth.redirectUri` if a server pins the redirect.
3. **Client ID Metadata Document (CIMD / SEP-991)** — some servers (e.g. Slack) support neither a static client nor DCR, and instead advertise `client_id_metadata_document_supported: true`. For these, the client presents an HTTPS URL that hosts a JSON metadata document; that URL becomes the `client_id`. Hooman sends `oauth.clientMetadataUrl` (falling back to a bundled default) whenever the server supports it.

If a server supports none of these, authorization fails with `Incompatible auth server: does not support dynamic client registration` — supply a `clientId` or `clientMetadataUrl`.

### Hosting a CIMD document

The metadata document is a static JSON file served over HTTPS. A copy ships in this repo at [`docs/public/oauth/client-metadata.json`](https://github.com/vaibhavpandeyvpz/hooman/blob/main/docs/public/oauth/client-metadata.json) and is published via this site at `https://vaibhavpandey.com/hooman/oauth/client-metadata.json`, which is the default `clientMetadataUrl`.

Requirements when hosting your own:

- The URL must be **HTTPS with a non-root path** (a bare domain is rejected).
- The document's own `client_id` field must equal the hosted URL **exactly** (self-referential).
- `redirect_uris` must include Hooman's loopback callback path `/mcp/oauth/callback`. Per RFC 8252 the loopback port is matched flexibly, so list the port-less hosts (`http://127.0.0.1/mcp/oauth/callback` and `http://localhost/mcp/oauth/callback`).
- `token_endpoint_auth_method` is `"none"` (public client — the document is public and holds no secrets).

Override the default per server:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "slack": {
      "type": "streamable-http",
      "url": "https://mcp.slack.com/mcp",
      "extensions": {
        "com.vaibhavpandey.hooman": {
          "oauth": {
            "enabled": true,
            "clientMetadataUrl": "https://vaibhavpandey.com/hooman/oauth/client-metadata.json"
          }
        }
      }
    }
  }
}
```

### Auth commands

```bash
hooman mcp auth <server>                # OAuth login for a configured MCP server
hooman mcp logout <server>              # Clear stored OAuth credentials
hooman mcp logout <server> --scope all  # Scope: all, client, tokens, discovery
hooman mcp status                       # Show MCP server auth status
```

## Lazy MCP tool discovery

Connected MCP tools are listed once when the agent session starts and stored in a hidden MCP catalog.

- Use `search_tools` to find relevant MCP tools by natural-language query.
- Use `activate_tools` to make selected MCP tools available in the current session.
- Activated MCP tools become available on the next model cycle.
- Session modes still apply: if a tool is blocked in `ask` or `plan` mode, activation skips it instead of exposing it.

This keeps large MCP setups usable without sending every tool schema to the model up front.

## Instructions

MCP server `instructions` from the protocol `initialize` response are appended to Hooman's system prompt, after local `instructions.md` and session-specific prompt overrides. Hooman reads these automatically from every connected server.

## Next: Channels

For event-driven automation — `hooman daemon`, the `hooman/channel` capability, and suggested ecosystem servers — see [Channels](/hooman/guides/mcp/channels/).
