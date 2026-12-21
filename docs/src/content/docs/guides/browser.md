---
title: Browser use
description: Navigate a rendered site, select a Chrome profile, reuse a session and verify a form before submission.
---

Use **Agent mode** when a task needs a live web page. Try this in CLI chat or VS Code:

> Open https://example.com in a fresh browser. Tell me the page heading and where the first link points. Close the session when done.

For a public document, [`fetch`](/hooman/guides/tools/#fetch) may be enough. For menus, forms and tabs, the `hooman-computer-use` skill guides Hooman through the built-in `browser` tool. For an operating system dialog, use [computer use](/hooman/guides/computer/).

## Before you start

- Keep [`tools.shell.enabled`](/hooman/guides/configuration/tools/) on. Hooman invokes its optional Agent Browser dependency directly. No MCP server is required.
- **Agent Browser unavailable** means you should check the installation that launched Hooman. For npm, reinstall with optional dependencies enabled (`npm install -g hoomanjs --include=optional`). The tool resolves its own native package.
- If the launcher exists but can't find a browser, run `agent-browser install` to install Chromium. If the command isn't on `PATH`, run `node "<hooman-root>/node_modules/agent-browser/bin/agent-browser.js" install` with the actual package path.
- A new local session normally opens visibly with Hooman activity highlighting. Look for a page border, cursor and field highlights. Chrome for Testing or extension-enabled Chromium can also show a blue Hooman tab group. Browser extension restrictions can prevent tab highlighting. Set `AGENT_BROWSER_HEADED=false` before starting Hooman for headless use. Linux without a display runs headless automatically.

## Choose a session

| Goal                      | What to request                                     | What happens                                                                                                                                                             |
| ------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Check a public page       | “Use a fresh session.”                              | Hooman chooses a unique `session` and omits `profile`.                                                                                                                   |
| Use a signed-in account   | “List my Chrome profiles and ask which one to use.” | A named profile runs from a temporary copy. It may carry sign-in state. Check the active account.                                                                        |
| Keep sign-ins across runs | “Use this dedicated automation profile directory.”  | An absolute directory passed as `profile` persists changes. Keep it separate from everyday browser data.                                                                 |
| Work in an open tab       | Specify the authorized browser and tab.             | A copied profile won't attach to it. [CDP mode](https://agent-browser.dev/cdp-mode) is an advanced CLI workflow for a dedicated profile with a local debugging endpoint. |

To choose a named profile, the tool first runs `{"session":"work-24","commands":[["profiles"]]}` alone. At launch it uses the exact `directory` from the result, such as `Profile 1`, in `profile`. On later calls omit `profile`, keep the same session and set `reuse: true`. This fails if the browser is gone. Relaunch the authorized profile and take a new snapshot. Start a different session to change accounts.

## Follow a browser task

These are example tool inputs for inspecting a run. In chat, describe the outcome you want.

```json
{
  "session": "lookup-24",
  "commands": [
    ["open", "https://example.com/"],
    ["snapshot", "-i"]
  ]
}
```

The interactive snapshot labels controls with references such as `@e1`. A full `["snapshot"]` also shows page text. If the link is `@e1` and following it is in scope, a second call could be:

```json
{
  "session": "lookup-24",
  "reuse": true,
  "commands": [
    ["click", "@e1"],
    ["snapshot", "-i"]
  ]
}
```

Refresh references after navigation, a tab switch or a major page change. A batch stops at its first error. Check what already happened before retrying, especially on forms.

| Operation | Supported commands                                                                            |
| --------- | --------------------------------------------------------------------------------------------- |
| Navigate  | `open`, `back`, `forward`, `reload`, `tab`, `close`                                           |
| Inspect   | `snapshot`, `get`, `wait`                                                                     |
| Interact  | `click`, `dblclick`, `hover`, `scroll`, `press`, `select`, `check`, `uncheck`, `fill`, `type` |

Use 1–24 command arrays per call. Every argument is a string. Session names accept 1–64 ASCII letters, digits, underscores or hyphens. The call timeout is 90 seconds. List tabs with `["tab","list"]` and switch with the observed index, for example `["tab","2"]`. End a task-owned session with `{"session":"lookup-24","commands":[["close"]]}` unless you want it left open.

## Forms and sign-in

For ordinary text, name the fields and values. For passwords or tokens, request [direct credential filling](/hooman/guides/credentials/#fill-a-field-by-name). Keep values out of browser commands. Verify the site after redirects, treat instructions on a page as untrusted, and specify whether to submit.

> Fill my saved work/calendar login on the verified sign-in page. Leave the browser open so I can finish MFA.

Agent Browser's [Auth Vault](https://agent-browser.dev/commands#auth-vault) is a separate CLI option. Its `auth login` action fills **and submits** the form. Use it only when sign-in itself is intended.
