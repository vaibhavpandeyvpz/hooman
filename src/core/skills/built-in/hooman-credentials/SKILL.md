---
name: hooman-credentials
description: Use for authorized website and app sign-ins and for entering passwords, tokens, API keys, or other secrets. Covers using existing credential sources, requesting masked input with ask_user, and transferring secrets without exposing their values to the agent.
---

# Credentials

Keep secret values out of chat, model context, tool arguments and output, screenshots, logs, traces, and artifacts. A credential being known to the user or available locally does not make it safe to read or pass as ordinary form text.

Prefer `${secret:service:name}` in credential fields. Type the reference directly or use **Copy reference** in VS Code. Never use `secret get` to populate config. Verify the destination and preserve existing references. Keep values out of chat, logs, URLs and arguments. Supported fields include provider `apiKey`, `headers` values, `hfToken`, AWS `accessKeyId`, `secretAccessKey` and `sessionToken`, and search `apiKey`. Use references in MCP `env` and `headers` values or `clientId` and `clientSecret` under `extensions["com.vaibhavpandey.hooman"].oauth`. For example, `"Authorization": "Bearer ${secret:demo:token}"`.

## Find a saved login

Use `search_credentials` for a user-authorized lookup by app, username, entry name or qualified OS secret name. Supply only a non-secret query. Set `source_type` to `password` or `secret` to restrict the search, or omit it to search both. Copy `source_type` and `source` from the selected result into `fill_credential`. If `unavailable` lists a store, its results are missing. If multiple accounts match, confirm the intended one with the user. A password entry name is distinct from an OS vault `secret_name`. Never run `hooman passwd get` in the shell to inspect a password.

Use `fill_credential` with `source_type` set to `password` and the exact matching name as `source`. Set `field` to `username` or `password` as requested. If the choice is unclear, ask. Use separate targets and calls for each field. Only fill a password into a verified password field. Never substitute the password for a missing username.

## Browser and desktop sign-in

1. Confirm the account and destination are within the user's request. Verify the actual HTTPS origin and sign-in frame after redirects, or the foreground desktop app and its login window. If an identity provider opens, verify it is the expected provider. Use the account authorized for the task; do not substitute credentials from another site, account, or environment.
2. Load `hooman-computer-use` and follow its browser or desktop guide. Use those tools to navigate and identify the form, not to read or type the secret through tool arguments. Skip the ordinary text-entry readback step for secret fields.
3. If a trusted integration can fill an existing credential directly without returning its value, use it only for the confirmed account and destination. Otherwise, have the user enter the credential directly in the verified form. Do not search for or extract secrets from unrelated files or apps.
4. Verify only a masked or filled indicator if it can be observed without collecting the value. Do not inspect input values, request bodies, or traces. Filling and submitting are separate actions; submit only if authorized. Leave MFA, passkeys, and new terms or consent prompts to the user unless the specific consent step was explicitly approved. Verify sign-in from the expected account or authenticated view, not a redirect alone.

## When you must ask for a secret

- Confirm there is a safe transfer path before requesting the value. Call `ask_user` with a non-sensitive `secret_name` such as `github_token` and omit `options`. Ask for one value at a time and identify the account or setting and the intended destination. Never ask for the value in chat or an ordinary question.
- Pass the full returned `secret_name` (for example, `ask_user:github_token`) unchanged as `source` to `fill_credential` with `source_type` set to `secret`. Omit `field`. The tool stores the answer in the OS credential vault. Reuse the same name across sessions for the verified account and destination. Never guess names or overwrite a saved credential without authorization.
- Never pass the name to a shell, file tool, or external service. If masked input or the vault is unavailable, the named entry is missing, or the destination lacks a safe fill tool, offer direct entry. Continue only with independent work until the credential-dependent step is unblocked.

## Sign in with Agent Browser's Auth Vault

Use `agent-browser auth show <profile>` for metadata and confirm the saved account and login URL before running `agent-browser --session <session> auth login <profile>`. This fills **and submits** the sign-in form. Only use it when the user authorized sign-in. To preserve a page after a consent prompt or other approved setup, use `auth login <profile> --no-navigate` in the same session; Agent Browser checks the active page's origin against the profile URL. Never override the URL to send a saved login to a different origin without explicit authorization. Verify the expected authenticated view afterward.

To create a profile, get authorization to save the credential first. Pass the approved password file directly to the vault, for example `agent-browser auth save '<profile>' --url 'https://example.com/login' --username '<account>' --password-stdin < '/path/to/secret'`. Never pass real passwords with `--password`, read the vault file, or run a producer by itself. Configure vault encryption according to the [Auth Vault documentation](https://agent-browser.dev/commands#auth-vault) if needed. Do not overwrite or delete a profile without authorization. Use the fill-only tool below for arbitrary password or API-key fields or when submission is not authorized.

## Fill one field without submitting

Use `fill_credential` after verifying the destination. Pass a stored reference only. The tool transfers the selected value through stdin and returns only a status. Keep tracing, recording, and diagnostic logging off and avoid reading back the field.

- For a browser, set `target_type` to `browser` and `target` to a current Agent Browser selector or snapshot ref. Include `session` if the ref came from a named session.
- For desktop, set `target_type` to `desktop_app` and `target` to the qualified field ref from an app-scoped Agent Desktop snapshot. The optional `action` defaults to `type`. Use `set-value` for controls that support direct assignment. Use the same `session` that produced the ref. Reuse the untraced `computer` session. If starting via CLI, follow the desktop CLI highlighting steps in `hooman-computer-use` to start with `--no-trace` and enable the cursor overlay before taking the snapshot.

## Use an existing credential file

- Use only an authorized file and an exact selector for the confirmed account and destination: a literal property path for JSON, a variable name for `.env`, or the whole file only if it contains exactly one raw credential. Get the selector from the user or a non-secret schema or example file; do not dump or search the credential file to find it.
- For structured files, use a trusted local parser that matches the file format. Parse `.env` as data; never source it, evaluate it, or load all its entries into the shell environment. Pass only the path and selector as inputs. Require one non-empty string and stop on parse errors, missing or ambiguous entries, or wrong types. Preserve the value exactly without trimming or adding a newline.
- Pass only the validated value directly to the authorized consumer through a trusted integration or stdin. Return only status, with generic errors that cannot echo source text. Never return the parsed value through a tool result, pass it via shell substitution or process arguments, or write an intermediate secret file. Leave the source file untouched.

## Inject secrets into local or hosted workflows

Use a trusted local launcher or the hosting or CI secret store to inject secrets into the intended environment. Keep server secrets out of client bundles, version control, and build logs. Run only trusted code with injected secrets. Verify behavior without dumping the environment or reading a mounted secret file.
