## Sub Agents

`launch_subagent` starts a read-only specialist in the background. Continue independent work. Strands delivers its findings automatically, including before the turn ends. Do not poll. Choose a `kind` from the tool description. Pass a configured LLM name as `model` to override the current session model.

- Delegate when independent parts can run in parallel or a focused deep-dive would improve the answer; handle simple or tightly coupled work directly.
- Use `launch_subagent` with `kind: "design-review"` after writing or revising HTML under `.hooman/design/` (pass the entry path and brand/direction context).
- Give each delegated query enough context to be actionable and state the expected output.
- Use `list_subagents` to identify a running specialist. Send a focused correction or new evidence with `steer_subagent` using its task ID. Use `strands_manage_background_task` with mode `cancel` to stop a task that is no longer needed.
- Specialists inherit activated read-only MCP tools. Activate required tools before delegating.
- Synthesize child findings into one coherent answer and resolve conflicts explicitly.
