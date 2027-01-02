---
title: Hooman privacy policy
description: How Hooman Desktop and its shared runtime use project files, conversations, account credentials and device information, and how to manage stored data.
---

**Last updated January 2, 2027**

This policy covers Hooman Desktop, including the Windows app distributed through WinGet, and the Hooman runtime used by the CLI, VS Code extension and SDK. Hooman is published by Vaibhav Pandey. For privacy questions, contact [contact@vaibhavpandey.com](mailto:contact@vaibhavpandey.com).

You can use a local model without a Hooman account. A model running on your device processes requests there. Choosing a local model still allows separate network activity such as model downloads, web searches and tools that contact other services.

## Projects and conversations

Hooman uses your prompts, attachments, project paths, relevant file contents, code changes and command output to answer questions and perform tasks. To resume work, it saves conversations and related data on the computer running Hooman. Project memory can retain information from a conversation for later tasks. Files, tool output and chat history can contain personal information or credentials.

The default profile is `~/.hooman` (`%USERPROFILE%\.hooman` on Windows). It holds settings and project data such as sessions, attachments and memory. Desktop also remembers preferences and the last project in its local application data. Project settings and files created or edited in your workspace can remain there independently of the profile.

## Passwords and account access

Hooman can save credentials so you can authenticate to a service or fill a login form.

- **Saved logins.** Hooman encrypts the password in `hooman.db`. Entry names, usernames and app labels are readable in that database so you can find a login.
- **Named secrets.** The operating system credential store holds named secrets such as API tokens and the key for decrypting saved passwords. On Windows this is Windows Credential Manager.
- **Configuration.** Keys typed directly into configuration files are stored as plain text. Use [secret references](/hooman/guides/credentials/#use-secrets-in-configuration) instead. Connections using MCP OAuth can save authorization tokens in `mcp-oauth.json` in your profile.

Credential tools can return matching entry names to the model. When you fill a field by name, Hooman sends the selected value to the target app or web page. Check the destination before approving a fill. Configured providers, servers and subprocesses can receive the credentials needed to connect. Values visible in a screenshot, log or tool result may become part of a conversation.

## When information leaves your device

- **Hosted models.** The provider receives the context needed to generate a response. This can include messages, earlier turns, code, attachments, images, memory and tool results.
- **Search, plugins and tools.** Search providers receive queries. Websites, connected servers and programs can receive tool inputs or files and send results back. Commands and integrations can use accounts already signed in on your device.
- **Voice and screen features.** Voice chat uses the microphone when you start it. Cloud speech services receive audio for transcription or text for playback. Transcripts enter the chat. In supported clients, voice chat shares the foreground app and window title by default and can send focused-window screenshots to an image-capable model. You can turn off these options in [voice settings](/hooman/guides/voice/#privacy-and-playback). Browser and computer tools can also capture visible content.
- **Downloads and connections.** Services that supply models or other resources receive requests for those resources. As with other network requests, the receiving service can see connection information such as your IP address.

Each external service handles the data it receives under its own policies. Review those policies and your account settings before sharing sensitive material. If another application embeds the Hooman SDK, that application may also collect or retain data under its own policy.

## Control and delete your data

Choose a local model, disable web search and disconnect unused integrations to limit network sharing. Review project settings and approval requests before allowing tools to act.

Local data can remain across restarts and after uninstalling the app. To remove it, use the controls for the relevant store.

- In Desktop, right-click a session in history and choose **Delete**. Archiving keeps the session. Separate copies, project memory and changes to files may remain.
- Use the [password and secret controls](/hooman/guides/credentials/) to delete individual entries. Use `hooman mcp logout <server>` to clear stored OAuth credentials for a server.
- To remove remaining profile data, close Hooman clients and background processes, back up anything you want to keep, then remove the relevant local data. Removing the profile alone does not clear the operating system credential store or Desktop application data.

Deleting local data does not remove copies held by third parties or revoke an account token. Use the provider’s controls to revoke access or request deletion. If you contact the publisher for help, leave passwords, tokens and confidential project files out of your message.
