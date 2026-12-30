---
title: Compaction
description: Tune context compaction via the compaction block in config.json.
---

The `compaction` block tunes how the agent's conversation history gets compacted once it grows large. Both fields are optional and are filled in with defaults on load.

## Fields

| Field   | Type   | Default | Notes                                                                                                              |
| ------- | ------ | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `ratio` | number | `0.75`  | Context-window utilization at which older history is summarized (e.g. `0.75` = 75% full). Must be `0..1`.          |
| `keep`  | number | `5`     | Number of most recent messages always kept verbatim, by automatic compaction and `/compact`. Non-negative integer. |

Compaction can also be triggered manually mid-session with `/compact` in `chat` — see [Chat commands](/hooman/guides/cli/#chat-commands).

## How context is managed

Hooman uses the Strands Agents context manager with this pipeline:

1. **Large tool results are previewed as they arrive.** Results over ~5,000 tokens get a preview of about 2,000 tokens. For complete JavaScript or TypeScript reads (including JSX and TSX), Hooman uses the TypeScript parser to show function and method signatures with line numbers when they fit. Partial reads, unsupported formats and parse failures keep the standard head-and-tail preview.
2. **Older history is summarized** once context utilization reaches `ratio`, keeping the last `keep` messages verbatim.
3. If the model still reports a context-window overflow, the pipeline re-runs and a final emergency truncation step frees space.

Original content is archived under `offloaded-content/` in the project storage directory. Truncated or summarized blocks end in `[ref: <id>]`, and the agent can read the original back with the `retrieve_context` tool. For long results, pass a `pattern` or `line_range` to retrieve a section.

- Shell output is archived before previewing. A requested tail, a file read limited to specific lines, or output already cut by an external terminal only contains what the tool received. The shell flags truncation reported by a terminal host.
- A fork gets an independent copy of the source session’s archive. Lazy sessions select the archive for the active session ID on each invocation.
- Each subagent uses the same compaction settings and a private archive for its own tool results.

Utilization is measured against the model's context window as known to the SDK. For models it does not know (for example many local or custom endpoints), a default window is assumed; overflow recovery still applies.

## Example configs

Defaults (equivalent to omitting `compaction` entirely):

```json
{
  "compaction": {
    "ratio": 0.75,
    "keep": 5
  }
}
```

More aggressive compaction, keeping fewer verbatim turns:

```json
{
  "compaction": {
    "ratio": 0.5,
    "keep": 2
  }
}
```
