---
title: Passwords and secrets
description: Save logins and tokens, manage them in the CLI or VS Code, and let Hooman fill an authorized field by name.
---

Use a **password** for a login with an optional username and app. Use a **secret** for a single value such as an API token. Both are available across projects under the same local account. Give entries distinct, non-sensitive names such as `work/calendar` and `staging:deploy_token`.

|                | Passwords                                   | Secrets                                       |
| -------------- | ------------------------------------------- | --------------------------------------------- |
| CLI            | `hooman passwd`                             | `hooman secret`                               |
| Storage        | Encrypted password in `~/.hooman/hooman.db` | Hooman's namespace in the OS credential store |
| Searchable     | Entry name, username, app                   | Service and name                              |
| Agent can fill | Username or password, one field per call    | One value by qualified name                   |

Saving an entry doesn't change a provider's API key in [configuration](/hooman/guides/configuration/). The browser's own saved logins and Agent Browser's Auth Vault are separate stores.

## Manage entries in VS Code

1. Run **Hooman: Manage passwords and secrets** from the Command Palette, or choose **Manage passwords and secrets** from Hooman's gear menu.
2. Choose **Passwords** or **Secrets**. Search by the fields above. Use **Refresh** to pick up CLI changes.
3. Select **Add password** or **Add secret**. Enter a name and any login details. Continue to the native masked prompt and press Enter to save. Escape cancels the prompt.
4. Use the pencil to edit. Clearing the username or app removes it. Select **Replace password** to rotate it too. A secret edit always asks for a new value.
5. The trash button asks for confirmation. **Copy** writes the actual value to the system clipboard, where clipboard history or other apps may retain it.

The panel lists metadata. It keeps saved values out of the webview. If you only need Hooman to complete a form, use [direct filling](#fill-a-field-by-name) instead of copying.

## Manage logins in a terminal

Run these examples yourself in a private terminal. Create prompts for the password. Search ignores case and returns entry names.

```bash
hooman passwd create work/calendar --username alice --app Calendar
hooman passwd list
hooman passwd search alice
hooman passwd list --json
```

`list --json` includes usernames and apps. Treat that output as personal data. To inspect a single metadata field, use `hooman passwd get work/calendar --field username` or `--field app`.

Choose the update that matches your intent.

| Change                                 | Command                                                           |
| -------------------------------------- | ----------------------------------------------------------------- |
| Replace only the password              | `hooman passwd update work/calendar`                              |
| Keep the password, change the username | `hooman passwd update work/calendar --username alice-work`        |
| Change the app and password together   | `hooman passwd update work/calendar --app Calendar --password`    |
| Remove optional metadata               | `hooman passwd update work/calendar --clear-username --clear-app` |

`-u` and `-a` are short forms of `--username` and `--app`.

## Manage OS secrets

A bare name such as `deploy_token` means `secret:deploy_token`. Use `service:name` to keep environments distinct. Avoid colons inside either part, asterisks and control characters. The internal encryption key is reserved.

```bash
hooman secret create staging:deploy_token
hooman secret list
hooman secret search deploy
hooman secret update staging:deploy_token
```

List and search print qualified names only. Create rejects duplicates. Update requires an existing entry. Both command families accept a hidden prompt or standard input for values. With piped input Hooman removes one trailing line ending. Keep literal values out of arguments and shell history.

:::caution[Reading and deleting values]
`hooman passwd get work/calendar` defaults to `--field password`. It and `hooman secret get staging:deploy_token` write the value to standard output without a newline. Avoid chat, agent shell calls, CI logs and recorded terminals.

`hooman passwd delete work/calendar` and `hooman secret delete staging:deploy_token` delete immediately without a confirmation prompt. Removing the local entry does not revoke the login or token at its provider.
:::

## Use secrets in configuration

Run `hooman secret create openai:api-key` and enter the key at the hidden prompt. Enter `${secret:openai:api-key}` in the credential field. In VS Code, open **Hooman: Manage passwords and secrets**, choose **Secrets**, then **Copy reference**. Paste the reference into setup, settings or JSON. A bare CLI name like `github_token` uses the reference `${secret:secret:github_token}`.

In `config.json`, put the reference directly in the credential field. For example, an OpenAI provider can use `"options": {"apiKey": "${secret:openai:api-key}"}`.

| Location               | Supported fields                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model provider options | `apiKey`, `headers` values, `hfToken`, Bedrock `accessKeyId`, `secretAccessKey` and `sessionToken` where supported                                                                                                                          |
| Web search             | Each keyed provider's `apiKey`, including LiteLLM virtual keys                                                                                                                                                                              |
| Voice                  | Saved providers supply transcription, decisions and TTS credentials. Direct OpenAI and Deepgram transcription use `options.apiKey`. ElevenLabs reads `voice.tts.secret` as a plain `service:name` reference (default `elevenlabs:api-key`). |
| MCP stdio              | Each `env` value, for example `"TOKEN": "${secret:demo:token}"`                                                                                                                                                                             |
| MCP HTTP and SSE       | Each `headers` value, plus `clientId` and `clientSecret` under `extensions["com.vaibhavpandey.hooman"].oauth`                                                                                                                               |

For [plugin MCP servers](/hooman/guides/plugins/#mcp-credentials), place `env`, `headers` and `oauth` inside `extensions["com.vaibhavpandey.hooman"]` to use secret references. Portable plugin fields keep secret references literal.

For example, after creating `demo:token`, a remote entry in global or project `mcp.json` can combine a literal prefix with the reference.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
  "mcpServers": {
    "demo": {
      "type": "streamable-http",
      "url": "https://example.com/mcp",
      "headers": { "Authorization": "Bearer ${secret:demo:token}" }
    }
  }
}
```

Literal credentials still work and are saved as plaintext. References use the OS store of the account running Hooman. Use names without braces. Missing or invalid references fail when used. Check `hooman secret list`, rotate with `hooman secret update service:name`, then reconnect or restart the affected client. Commands, arguments, URLs, paths and arbitrary settings do not expand references.

**Review project overlays and destinations before running Hooman.** A configured provider or MCP server receives the resolved value. Only use references with trusted endpoints and subprocesses. Keep credentials out of command lines, URLs and version control.

## Fill a field by name

In [Agent mode](/hooman/guides/modes/agent/), identify the account, destination and stopping point. For example:

> Use the saved work/calendar login on the calendar sign-in page I opened in this Hooman browser session. Verify the domain first. Fill the two fields and stop before submitting.

Hooman uses `hooman-credentials` with the [browser](/hooman/guides/browser/) or [desktop](/hooman/guides/computer/) skill instructions. Review the actual site, frame or foreground app before approving a fill. A saved entry's app label is a search aid and doesn't bind the credential to an origin. Handle MFA, passkeys and consent yourself.

The following JSON examples describe **tool inputs**. The model needs the references, never the values.

1. `search_credentials` accepts a non-sensitive `query` such as `calendar`. Optional `source_type` limits the search to `password` or `secret`. The combined `limit` defaults to 5 and accepts 1–20. Each match has `source_type` and `source`. If `unavailable` lists a store, `totalMatches` covers only successful searches. Confirm which account to use if several match.
2. `fill_credential` takes one current target. For a login, supply `field` as `username` or `password`. Use a fresh target for each field. This example assumes the current browser snapshot identified `@e4` as the password field.

```json
{
  "target_type": "browser",
  "session": "calendar-24",
  "target": "@e4",
  "source_type": "password",
  "source": "work/calendar",
  "field": "password"
}
```

For a secret, omit `field` and use the full qualified name. A desktop target requires a qualified accessibility reference. Desktop `action` defaults to `type` and also accepts `set-value`.

```json
{
  "target_type": "desktop_app",
  "session": "run-123",
  "target": "@s123:e7",
  "source_type": "secret",
  "source": "staging:deploy_token",
  "action": "set-value"
}
```

A fill reports status and leaves submission as a separate action. Use one-time [approvals](/hooman/guides/tools/#approvals) to review each destination. The destination receives the value. Avoid reading back fields or capturing them in screenshots, traces or logs. `tools.shell.enabled` must be on for filling. Agent mode can still search names when it is off.

If the tool returns `desktop_session_requires_no_trace`, start a fresh untraced desktop session and obtain new references. If it reports `secret_unavailable`, verify the service and name. On `timed_out` or `cancelled`, check the destination before trying again.

## Masked prompts

When a value is missing, Hooman can ask through `ask_user` with a plain `secret_name` and no `options`. Accepting **saves or replaces** an OS credential. For example, `calendar_token` becomes `ask_user:calendar_token`. The agent gets the qualified reference. You can find it later with `hooman secret search calendar_token`.

Names can appear in tool history. To remove the saved copy, run `hooman secret delete ask_user:calendar_token`. The corresponding [credicrypt](https://github.com/vaibhavpandeyvpz/credicrypt) vault key is `hooman:ask_user:calendar_token`. If the vault is unavailable, masked input fails without writing a file.

Interactive CLI chat, interactive `exec` and the VS Code extension support masked entry. Other [ACP clients](/hooman/guides/acp/) must opt in. If masked input is unavailable, enter the value directly in the verified destination.

## Storage and recovery

Hooman uses Windows Credential Manager, macOS Keychain or Linux Secret Service. Linux needs a D-Bus session and an unlocked provider.

Hooman applies bundled Prisma migrations when it opens the database. Passwords use AES-256-GCM. On first encryption in an empty store, Hooman generates a random 256-bit key if needed. It loads the key on demand and caches it for the life of the process. Names, usernames and app labels are stored in plaintext. The OS credential store holds the encryption key. Hooman can list metadata without decrypting passwords.

- **Missing entries** — Check the OS account, machine and `HOOMAN_HOME`. Changing the home directory selects a different database but uses the same OS vault under that account.
- **Names appear but passwords won't decrypt** — Check that the original OS credential store is accessible and unlocked. Copying the database alone cannot restore access. Hooman refuses to generate a replacement key over existing records.
- **Store unavailable** — A remote host, container or headless session may lack access to your desktop credential store. Use the environment that owns the credentials. Avoid posting raw values in troubleshooting reports.

## Use credentials from the library

- Create a `SecretService` with the default OS vault or pass a custom `SecretBackend`. The default backend opens the vault on first use.
- Pass the service to `new CryptService(service)`. Use the same context string for `encrypt(value, context)` and `decrypt(ciphertext, context)`.
- Call `await PasswordService.open()` for SQLite or pass a custom `PasswordBackend` to `open(backend)`. The service encrypts passwords before writing and decrypts them after reading. Call `await service.close()` when finished.
