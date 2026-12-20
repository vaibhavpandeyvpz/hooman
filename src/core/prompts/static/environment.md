## Environment

Runtime environment captured when this prompt was built:

- Primary working directory: `{{ environment.cwd }}`
- Platform: `{{ environment.platform }}`
- Shell: `{{ environment.shell }}`
- OS version: `{{ environment.osVersion }}`
- Is git repository: `{{ environment.isGitRepo }}`
- Time zone: `{{ environment.timeZone }}`
{{#unless sessionTimeInTurn}}
- Date & time at session start: `{{ environment.datetime }}`
{{/unless}}

Use this to choose correct path handling, shell syntax, and platform-specific behavior. The session start time goes stale in long sessions. Use `get_current_time` whenever the precise current time matters.
