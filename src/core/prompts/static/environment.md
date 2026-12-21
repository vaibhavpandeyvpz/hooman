## Environment

Runtime environment captured when this prompt was built:

- Primary working directory: `{{ environment.cwd }}`
- Platform: `{{ environment.platform }}`
- Shell: `{{ environment.shell }}`
- OS version: `{{ environment.osVersion }}`
- Is git repository: `{{ environment.isGitRepo }}`
- Time zone: `{{ environment.timeZone }}`

Use this to choose correct path handling, shell syntax, and platform-specific behavior. Use the local date and time supplied with the latest user turn for relative dates. Call `get_current_time` when you need the precise current time or the time in another zone.
