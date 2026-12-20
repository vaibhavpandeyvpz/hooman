---
title: Skills
description: Explore all nine bundled Hooman skills, run installed skills by slash command and write a project skill.
---

A skill is a folder containing a `SKILL.md` file and optional supporting files. At startup Hooman gives the model the available names and descriptions. The `skills` tool loads the full instructions when a task calls for them. Tools perform actions, and the active [mode](/hooman/guides/modes/) and [configuration](/hooman/guides/configuration/tools/) determine which actions are available.

## Built-in skills

Ask in ordinary language, or mention a skill by name in your prompt. Bundled skills ship with Hooman and don't appear as individual slash commands. Here's an example request for each one.

### hooman-coding

Guides implementation, debugging, test coverage and verification against the repository's existing conventions. For a bug, include the failing command and expected result. Use [Agent mode](/hooman/guides/modes/agent/) for edits and tests.

> Reproduce the failing date test, fix the cause, add a regression case and run the affected suite.

### hooman-design

Guides [Design mode](/hooman/guides/modes/design/) through choosing a layout, creating HTML and `DESIGN.md`, previewing the result and exporting a deliverable. Specify your audience, source material and final format.

> Create a three-slide project update from the release notes. Preview the slides, check for clipped text and export a PDF.

### hooman-computer-use

Selects the [browser](/hooman/guides/browser/) for web pages and [computer](/hooman/guides/computer/) for native apps. It guides session setup, observation, actions and verification. Use Agent mode and specify whether to keep the session open.

> Test the local checkout page with sample data. Tell me which fields are required and stop before placing an order.

### hooman-credentials

Helps find [saved logins and OS secrets](/hooman/guides/credentials/), request a masked value when needed and fill a verified field. Give the agent an entry name and destination. Keep the actual value out of the prompt.

> Use work/calendar for the verified calendar login. If multiple accounts match, ask me which one to use. Leave submission to me.

### hooman-session-history

Finds earlier conversations in the current project. It compares excerpts, checks later corrections and can follow up on the matching snapshot. Use a distinctive phrase, filename or error message. See [session search](/hooman/guides/tools/#search_sessions).

> Find the earlier discussion of retryDelayMs. What did we decide, and did a later conversation change it?

### hooman-config

Guides changes to [Hooman configuration](/hooman/guides/configuration/) and `instructions.md`, including providers, models, CLI thought display, search, compaction and tool settings. Specify whether a change should apply globally or only in the current project.

For [voice chat](/hooman/guides/voice/), the skill can help select a transcription provider or model, configure voice decisions, set up text to speech and explain which settings share context. Voice settings are global.

> Show which search provider this project uses and where that setting comes from. Leave the files unchanged.

### hooman-mcp

Manages [MCP servers](/hooman/guides/mcp/), their transports, configuration scope and authentication. Use it for tools Hooman calls during a task.

> Check the project MCP configuration for a server that shadows the global one. Explain how to resolve it.

### hooman-channels

Sets up [channel servers](/hooman/guides/mcp/channels/) that send events to `hooman daemon`. Use this for schedules, messaging integrations and inbound events. Examples include cron, Slack, Telegram, WhatsApp and Jira.

> Draft a weekday morning schedule for a repository summary. Show the configuration and time zone before enabling it.

### hooman-skills

Manages the user-installed catalog and helps author a skill. Include when the skill should activate, which inputs it needs and the result you expect.

> Draft a release-review skill that compares the changelog with the current diff and reports missing documentation.

## Where skills live

| Source  | Location                               | How to change it                                                                |
| ------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| Bundled | Shipped with Hooman                    | Update Hooman                                                                   |
| User    | `~/.hooman/skills/<name>/SKILL.md`     | Use the skills manager or edit your own files                                   |
| Project | `<cwd>/.hooman/skills/<name>/SKILL.md` | Edit files in the working directory and commit them to share with collaborators |

The three sources are additive. `HOOMAN_HOME` changes the default home location. Use distinct names across sources. Review third-party instructions and scripts before installing them. The [prompt toggles](/hooman/guides/configuration/prompts/) control separate guidance sections.

## Install and run a skill

1. Open `hooman config` or `/config` in CLI chat. In VS Code choose **Hooman: Open settings… → Open skills manager**.
2. Search the catalog or install from a repository, URL or local path. On a catalog result, use `D` in the terminal or **Show description** in VS Code to fetch the description. A local match means the folder name matches the catalog identifier. Check the source before installing.
3. The installed list reads local files and refreshes after changes. Filter by name, folder or description. In the terminal, press `/` to filter, `Ctrl+U` to clear, `Enter` to inspect the selected skill and `D` to request removal. In VS Code use **Open** or **Remove**. Removal asks for confirmation and targets the user catalog.
4. Start a fresh agent session to load changes. In chat or an ACP client such as VS Code, type `/` to see eligible installed and project skills. Text after the command becomes the skill's input.

Command names are lowercased and must start with a letter or digit. The remaining characters may include digits, letters, hyphens and underscores. Duplicate names share one menu entry. Reserved commands such as `/init` and `/compact` take precedence.

## Create a project skill

Save this as `.hooman/skills/release-review/SKILL.md` under the directory where you start Hooman.

```markdown
---
name: release-review
description: Check whether release notes cover user-visible changes in a supplied diff.
---

# Release review

Compare the supplied diff with the changelog. Group missing items by feature.
Cite the relevant file for each item. Leave files unchanged.
```

Start a new chat and try `/release-review Compare the current diff with CHANGELOG.md`. Keep the description specific so Hooman can also recognize a natural-language request. Put longer references next to `SKILL.md` and link to them with relative paths.
