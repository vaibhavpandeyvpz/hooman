---
title: Tools
description: Enable or disable built-in tools via the tools block in config.json.
---

The `tools` block toggles built-in runtime tools. Each toggle is optional; omitted fields are filled in with defaults on load. All tool toggles default to `true`.

## Fields

| Field                | Default | Tool(s) disabled when `false`                                                                                                                                                                                                 |
| -------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `todo.enabled`       | `true`  | `update_todos` — the task list tool.                                                                                                                                                                                          |
| `fetch.enabled`      | `true`  | `fetch` — fetching URL content (and optionally saving it to disk via `save_as`).                                                                                                                                              |
| `filesystem.enabled` | `true`  | Filesystem tools (`read_file`, `read_multiple_files`, `edit_file`, `edit_multiple_files`, etc.) **and** `grep`, which is bundled under this same toggle.                                                                      |
| `shell.enabled`      | `true`  | `shell`, [background jobs](/hooman/guides/tools/#shell) (`shell_output` and `shell_stop`), [`browser`](/hooman/guides/browser/), [`computer`](/hooman/guides/computer/) and [`fill_credential`](/hooman/guides/credentials/). |
| `sleep.enabled`      | `true`  | `sleep` — pausing execution for a duration.                                                                                                                                                                                   |
| `subagents.enabled`  | `true`  | `launch_subagent` — built-in read-only subagent launcher (`kind`: `research`, `code-review`, `quality-analyst`, `design-review`).                                                                                             |

The current [mode](/hooman/guides/modes/) also restricts availability. Only Agent mode exposes browser, desktop and credential tools. `search_credentials` remains available there even when shell access is off. `search_sessions` searches earlier conversations across all four modes.

`think`, `ask_user`, `get_current_time`/`convert_time`, and `switch_mode` have no config toggle. Fixed-mode sessions omit `switch_mode`. Design-mode tools (`preview_design`, `stop_design_preview`, `export_design`) are mode-gated — they appear only in [design mode](/hooman/guides/modes/design/), not via a `tools.*` toggle. `web_search` is controlled separately by [`search.enabled`](/hooman/guides/configuration/search/), not by this block. MCP-provided tools and installed skills aren't affected by `tools` either — see [MCP](/hooman/guides/mcp/) and [Skills](/hooman/guides/skills/).

For what each tool does and its arguments, plus the tool-approval flow (which is independent of these enable/disable toggles and not persisted in `config.json`), see [Tools](/hooman/guides/tools/).

## Example configs

Defaults (equivalent to omitting `tools` entirely):

```json
{
  "tools": {
    "todo": { "enabled": true },
    "fetch": { "enabled": true },
    "filesystem": { "enabled": true },
    "shell": { "enabled": true },
    "sleep": { "enabled": true },
    "subagents": { "enabled": true }
  }
}
```

Disable the shell group, filesystem tools and subagents. This also removes file reads and grep. Other capabilities such as fetch and MCP have separate controls.

```json
{
  "tools": {
    "shell": { "enabled": false },
    "filesystem": { "enabled": false },
    "subagents": { "enabled": false }
  }
}
```
