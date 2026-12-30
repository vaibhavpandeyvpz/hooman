---
title: Agent
description: Default session mode — full tool surface for implementation, edits, and shell.
---

![Agent mode showing a fix for zero-duration trips, the test run and Changes panel in VS Code](/hooman/screenshots/agent-mode.png)

**Agent** is the default session mode. Use it when you want Hooman to implement, edit files, run commands, and drive the full built-in tool surface.

```bash
hooman chat --mode agent
# or simply:
hooman chat
```

## Behavior

- Full filesystem tools (`read_file`, `read_multiple_files`, `edit_file`, `edit_multiple_files`, `create_directory`, `move_file`, …)
- [Browser use](/hooman/guides/browser/) and [native desktop apps](/hooman/guides/computer/) with the built-in `browser` and `computer` tools
- [Credential search and filling](/hooman/guides/credentials/) by saved reference
- [Earlier conversations](/hooman/guides/tools/#search_sessions) in the same project
- Shell with background jobs (`shell` / `shell_output` / `shell_stop`)
- Search, fetch, skills, MCP discovery (`search_tools` / `activate_tools`), subagents, todos
- `switch_mode` to move into Plan, Ask, or Design when the task calls for it

For HTML design artifacts (prototypes, decks, Figma/Sketch handoffs), prefer switching to [Design](/hooman/guides/modes/design/) so craft rules, `DESIGN.md`, and the `hooman-design` skill apply.

## After a plan

If you just left [Plan](/hooman/guides/modes/plan/) mode, the most recent plan file is available in session state. Read it early and seed `update_todos` from the plan's `tasks` when practical — keep the plan checklist and todos in sync yourself as you execute.

## Related

- [Modes overview](/hooman/guides/modes/)
- [Tools](/hooman/guides/tools/)
- [Approvals & Yolo](/hooman/guides/tools/#approvals)
