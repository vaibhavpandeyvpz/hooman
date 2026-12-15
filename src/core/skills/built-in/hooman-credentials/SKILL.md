---
name: hooman-credentials
description: Use for authorized browser and desktop sign-ins, QA logins, and handling passwords, tokens, API keys, or other secrets. Covers using existing credentials without reading them, requesting masked input with ask_user, and handing secrets to the authorized destination.
---

# Credentials

Keep secret values out of chat, model context, tool arguments and output, screenshots, logs, traces, and artifacts. A credential being known to the user or available locally does not make it safe to read or pass as ordinary form text.

## Browser and desktop sign-in

1. Confirm the account and destination are within the user's request. Verify the actual HTTPS origin and sign-in frame after redirects, or the foreground desktop app and its login window. If an identity provider opens, verify it is the expected provider. Prefer a dedicated, low-privilege test account for staging.
2. Load `hooman-computer-use` and read the matching guide before using Playwright or ComputerMate. Use those tools to navigate and identify the form, not to read or type the secret through tool arguments. Skip the ordinary text-entry readback step for secret fields.
3. If a trusted integration can fill an existing credential directly without returning its value, use it only for the confirmed account and destination. Otherwise, have the user enter the credential directly in the verified form. Do not search for or extract secrets from unrelated files or apps.
4. Verify only a masked or filled indicator if it can be observed without collecting the value. Do not inspect input values, request bodies, or traces. Filling and submitting are separate actions; submit only if authorized. Leave MFA, passkeys, and new terms or consent prompts to the user unless the specific consent step was explicitly approved. Verify sign-in from the expected account or authenticated view, not a redirect alone.

## When you must ask for a secret

- Confirm there is a safe transfer path before requesting the value. Call `ask_user` with `secret: true` and omit `options`. Ask for one value at a time and identify the account or setting and the intended destination. Never ask for the value in chat or an ordinary question.
- An answered request returns `secret_path`, not the value. Treat the scratch path as an opaque reference. Never open, print, encode, interpolate, or inspect its contents. If masked input is unavailable, dismissed, or fails, offer direct entry and continue only with independent work until the credential-dependent step is unblocked.
- Pass the file directly to the authorized consumer through a trusted file-based integration, stdin redirection, or a direct file copy to an authorized private location. Do not put the value into Playwright fill calls, desktop type calls, command-line arguments, or shell substitutions. If no safe path exists, stop the transfer.
- Remove the scratch file and its dedicated private temporary directory when finished or cancelled. Do not delete a user-owned credential source.

## Use an existing credential file

- Use only an authorized file and an exact selector for the confirmed account and destination: a literal property path for JSON, a variable name for `.env`, or the whole file only if it contains exactly one raw credential. Get the selector from the user or a non-secret schema or example file; do not dump or search the credential file to find it.
- For structured files, use a trusted local parser that matches the file format. Parse `.env` as data; never source it, evaluate it, or load all its entries into the shell environment. Pass only the path and selector as inputs. Require one non-empty string and stop on parse errors, missing or ambiguous entries, or wrong types. Preserve the value exactly without trimming or adding a newline.
- Pass only the validated value directly to the authorized consumer through a trusted integration or stdin. Return only status, with generic errors that cannot echo source text. Never return the parsed value through a tool result, pass it via shell substitution or process arguments, or write an intermediate secret file. Leave the source file untouched.

## Development, deployment, and unattended QA

Use a trusted local launcher or the hosting or CI secret store to inject secrets into the intended environment. Keep server secrets out of client bundles, version control, and build logs. Run only trusted code with injected secrets. Verify behavior without dumping the environment or reading a mounted secret file.
