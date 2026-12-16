---
name: hooman-credentials
description: Use for authorized website and app sign-ins and for entering passwords, tokens, API keys, or other secrets. Covers using existing credential sources, requesting masked input with ask_user, and transferring secrets without exposing their values to the agent.
---

# Credentials

Keep secret values out of chat, model context, tool arguments and output, screenshots, logs, traces, and artifacts. A credential being known to the user or available locally does not make it safe to read or pass as ordinary form text.

## Browser and desktop sign-in

1. Confirm the account and destination are within the user's request. Verify the actual HTTPS origin and sign-in frame after redirects, or the foreground desktop app and its login window. If an identity provider opens, verify it is the expected provider. Use the account authorized for the task; do not substitute credentials from another site, account, or environment.
2. Load `hooman-computer-use` and follow its browser or desktop guide. Use those tools to navigate and identify the form, not to read or type the secret through tool arguments. Skip the ordinary text-entry readback step for secret fields.
3. If a trusted integration can fill an existing credential directly without returning its value, use it only for the confirmed account and destination. Otherwise, have the user enter the credential directly in the verified form. Do not search for or extract secrets from unrelated files or apps.
4. Verify only a masked or filled indicator if it can be observed without collecting the value. Do not inspect input values, request bodies, or traces. Filling and submitting are separate actions; submit only if authorized. Leave MFA, passkeys, and new terms or consent prompts to the user unless the specific consent step was explicitly approved. Verify sign-in from the expected account or authenticated view, not a redirect alone.

## When you must ask for a secret

- Confirm there is a safe transfer path before requesting the value. Call `ask_user` with `secret: true` and omit `options`. Ask for one value at a time and identify the account or setting and the intended destination. Never ask for the value in chat or an ordinary question.
- An answered request returns `secret_path`, not the value. Treat the scratch path as an opaque reference. Never open, print, encode, interpolate, or inspect its contents. If masked input is unavailable, dismissed, or fails, offer direct entry and continue only with independent work until the credential-dependent step is unblocked.
- Pass the file directly to the authorized consumer through a trusted file-based integration, stdin redirection, or a direct file copy to an authorized private location. Do not put the value into CLI fill or type arguments, command-line arguments, or shell substitutions. If no safe path exists, stop the transfer.
- Remove the scratch file and its dedicated private temporary directory when finished or cancelled. Do not delete a user-owned credential source.

## Sign in with Agent Browser's Auth Vault

Use `agent-browser auth show <profile>` for metadata and confirm the saved account and login URL before running `agent-browser --session <session> auth login <profile>`. This fills **and submits** the sign-in form. Only use it when the user authorized sign-in. To preserve a page after a consent prompt or other approved setup, use `auth login <profile> --no-navigate` in the same session; Agent Browser checks the active page's origin against the profile URL. Never override the URL to send a saved login to a different origin without explicit authorization. Verify the expected authenticated view afterward.

To create a profile, get authorization to save the credential first. Pass the approved password file directly to the vault, for example `agent-browser auth save '<profile>' --url 'https://example.com/login' --username '<account>' --password-stdin < '/path/to/secret'`. Never pass real passwords with `--password`, read the vault file, or run a producer by itself. Configure vault encryption according to the [Auth Vault documentation](https://agent-browser.dev/commands#auth-vault) if needed. Do not overwrite or delete a profile without authorization. Use the fill-only tool below for arbitrary password or API-key fields or when submission is not authorized.

## Fill a browser field without submitting

After verifying the authorized page and field, call `fill_credentials_browser` with `secret_cmd` and `browser: { target, session }`. Use a current Agent Browser snapshot ref or selector for `target` and the same `session` that produced the ref, if named. The producer may select one value from an authorized local file or password manager. Hooman sends that value to Agent Browser's fill operation through stdin and returns only status. No vault entry is created, and the tool does not submit the form. Keep tracing, recording, and diagnostic logging off for credential entry, and do not snapshot or read back the filled value.

## Fill a desktop field with Agent Desktop

Take an interactive snapshot scoped to the authorized app or window and use the qualified ref of the intended field. Call `fill_credentials_desktop` with `secret_cmd` and `desktop: { ref, action, session }`. The default action is `type`; use `set-value` when the field supports a direct value assignment. Use the same session that produced the ref, if any. Start credential sessions with `agent-desktop session start --no-trace`; the tool will not send a credential to a traced session. The tool uses only the Agent Desktop copy installed with Hooman. If it is missing, the tool returns `desktop_unavailable`; it does not try another installation.

The tool runs the action headlessly and sends the value through `--stdin`. It returns only status and does not submit the form. Check the result without inspecting the new value or taking a snapshot that might reveal it.

## Supply a credential with `secret_cmd`

Use a trusted command that emits exactly one credential to stdout and exits successfully. Run it only through the credential tool, not the ordinary shell tool. Output is used as-is, so suppress any newline or formatting that is not part of the value. Examples of sources:

- A single-value file or `ask_user` scratch file: `cat '/path/to/secret'` where `cat` is available.
- One field from an authorized JSON file: `jq -ej '.credentials.password | strings' '/path/to/credentials.json'`.
- A trusted PowerShell script, such as `pwsh -NoProfile -File read-credential.ps1`, or an already-authorized password-manager CLI command that resolves one entry by reference. Do not use a command that needs interactive input.

The command and arguments are visible for approval: include only non-secret paths and references. Do not embed literal values or interpolate them into another command's arguments. Do not use commands that log, persist, or send the value elsewhere.

## Use an existing credential file

- Use only an authorized file and an exact selector for the confirmed account and destination: a literal property path for JSON, a variable name for `.env`, or the whole file only if it contains exactly one raw credential. Get the selector from the user or a non-secret schema or example file; do not dump or search the credential file to find it.
- For structured files, use a trusted local parser that matches the file format. Parse `.env` as data; never source it, evaluate it, or load all its entries into the shell environment. Pass only the path and selector as inputs. Require one non-empty string and stop on parse errors, missing or ambiguous entries, or wrong types. Preserve the value exactly without trimming or adding a newline.
- Pass only the validated value directly to the authorized consumer through a trusted integration or stdin. Return only status, with generic errors that cannot echo source text. Never return the parsed value through a tool result, pass it via shell substitution or process arguments, or write an intermediate secret file. Leave the source file untouched.

## Inject secrets into local or hosted workflows

Use a trusted local launcher or the hosting or CI secret store to inject secrets into the intended environment. Keep server secrets out of client bundles, version control, and build logs. Run only trusted code with injected secrets. Verify behavior without dumping the environment or reading a mounted secret file.
