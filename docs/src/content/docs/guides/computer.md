---
title: Computer use
description: Work in native desktop apps through accessibility snapshots, verify changes and end the session.
---

Use **Agent mode** for a native app, system dialog or window that a [browser session](/hooman/guides/browser/) can't reach. Open Calculator, then ask:

> Inspect Calculator and tell me which controls are available. Leave the display unchanged and end the automation session.

The `hooman-computer-use` skill uses the built-in `computer` tool, backed by Agent Desktop. It reads the accessibility tree and targets controls by reference. Use the app's actual name on your system.

## Check the environment

1. Run Hooman on the machine with the app and an active graphical session. A container or remote extension host may have no access to your local windows.
2. Keep [`tools.shell.enabled`](/hooman/guides/configuration/tools/) on. No MCP configuration is needed.
3. Ask Hooman to check Agent Desktop status. If necessary, run the executable's `status` command from the installed `agent-desktop` package. Use `bin/agent-desktop` on macOS or Linux and `bin/agent-desktop-win32-x64.exe` or `bin/agent-desktop-win32-arm64.exe` on Windows, matching Node's architecture. Follow its platform accessibility instructions.
4. If **Agent Desktop unavailable** appears, check platform support and reinstall Hooman with optional dependencies enabled. The tool uses its packaged executable.

## Follow a desktop action

These JSON examples show what the agent sends. Start with an app-scoped snapshot. Omit `session` on the first call.

```json
{
  "commands": [
    {
      "command": "snapshot",
      "args": { "app": "Calculator", "interactive_only": true, "compact": true }
    }
  ]
}
```

Hooman checks status, starts a session with tracing off and requests a visible Hooman cursor. The cursor is a visual indicator. On Wayland it may be unavailable even when the session works. Check the returned `session`, `cursor` and `results`.

If you then ask Hooman to click a button, it uses the session and qualified reference from that snapshot. The identifiers below are illustrative.

```json
{
  "session": "run-123",
  "commands": [
    { "command": "click", "args": { "ref_id": "@s123:e2" } },
    { "command": "snapshot", "args": { "app": "Calculator", "compact": true } }
  ]
}
```

Verify the resulting display. For dialogs, check the foreground app and window again before confirming. End the session with `{"session":"run-123","end":true}`, omitting `commands`. This releases the automation session and leaves the app open.

## Supported actions

| Task                    | Commands                                                                          |
| ----------------------- | --------------------------------------------------------------------------------- |
| Locate apps and windows | `status`, `list-apps`, `list-windows`, `list-displays`, `list-surfaces`, `launch` |
| Inspect controls        | `snapshot`, `find`, `get`, `is`, `wait`                                           |
| Interact                | `click`, `right-click`, `focus`, `type`, `set-value`, `clear`, `select`, `press`  |
| Change state            | `check`, `uncheck`, `toggle`, `expand`, `collapse`, `scroll`, `scroll-to`         |
| Manage windows          | `focus-window`, `restore`, `minimize`, `maximize`, `move-window`, `resize-window` |

Use `set-value` with `ref_id` and `value` for ordinary text. For a login, use [`fill_credential`](/hooman/guides/credentials/#fill-a-field-by-name) with `target_type: "desktop_app"` and an untraced session. Keep secrets out of ordinary arguments and avoid reading back sensitive fields.

## Recover from an interrupted task

- **A control disappeared** — Take a new snapshot of the correct window. References can expire after a dialog opens or the app redraws.
- **A batch failed** — Inspect `results` and `skipped`. Earlier actions remain in effect. Verify the app before repeating a save, send or other consequential action.
- **A request is too large or timed out** — Use smaller batches and wait for specific controls. Each call accepts 1–64 commands, up to 14,000 bytes of serialized command data, with a 75-second deadline.
