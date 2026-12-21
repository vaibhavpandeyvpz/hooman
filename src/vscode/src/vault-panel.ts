import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import * as vscode from "vscode";
import { resolveHoomanLaunch } from "./cli-launch";
import { confirmDelete } from "./confirm";
import type { InboundMessage, OutboundMessage } from "./shared/protocol";
import { performVaultAction } from "./vault-actions";
import type { VaultResult } from "./shared/vault";

async function run(args: string[], value?: string): Promise<string> {
  const launch = await resolveHoomanLaunch(args, { userSettingsOnly: true });
  return new Promise((resolve, reject) => {
    // Never forward child errors, stderr or command lines to the UI or log.
    const fail = () => reject(new Error("Vault operation failed"));
    const child = execFile(
      launch.command,
      launch.args,
      {
        env: launch.env,
        cwd: homedir(),
        windowsHide: true,
        timeout: 60000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, stdout) => (error ? fail() : resolve(stdout)),
    );
    child.stdin?.on("error", fail);
    child.stdin?.end(value);
  });
}

export class VaultPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  constructor(private readonly context: vscode.ExtensionContext) {}
  dispose() {
    this.panel?.dispose();
  }
  show() {
    if (this.panel) return this.panel.reveal();
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media");
    const panel = (this.panel = vscode.window.createWebviewPanel(
      "hooman.vault",
      "Hooman passwords and secrets",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [media],
        retainContextWhenHidden: true,
      },
    ));
    panel.iconPath = vscode.Uri.joinPath(media, "icon.png");
    panel.onDidDispose(() => {
      this.panel = undefined;
    });
    const view = panel.webview;
    let busy = false;
    view.onDidReceiveMessage(async (message: InboundMessage) => {
      if (message.type !== "vaultAction" || busy) return;
      busy = true;
      let result: VaultResult;
      try {
        result = await performVaultAction(message.action, {
          run,
          copy: (value) => vscode.env.clipboard.writeText(value),
          confirmDelete,
          ask: (title) =>
            vscode.window.showInputBox({
              title,
              password: true,
              ignoreFocusOut: true,
              prompt: "Press Enter to save or Escape to cancel.",
              validateInput: (input) => (input ? undefined : "Enter a value."),
            }),
        });
      } catch {
        result = {
          error:
            message.action.type === "list"
              ? "Couldn’t load entries. Check store access and that your Hooman CLI is up to date."
              : "Operation failed. Check the entry name, store access and whether the entry already exists.",
        };
      } finally {
        busy = false;
      }
      if (this.panel === panel)
        void view.postMessage({
          type: "vaultResult",
          result,
        } satisfies OutboundMessage);
    });
    const nonce = randomBytes(18).toString("base64");
    const asset = (file: string) =>
      view.asWebviewUri(vscode.Uri.joinPath(media, file));
    view.html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${asset("chat.css")}">
</head><body data-route="/vault"><div id="root"></div>
<script nonce="${nonce}" src="${asset("chat.js")}"></script></body></html>`;
  }
}
