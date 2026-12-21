import { basename, dirname } from "node:path";
import { Registry } from "../../core/skills/registry";
import * as vscode from "vscode";
import { confirmModal } from "./confirm";
import type { OutboundMessage } from "./shared/protocol";
import type { SkillsViewAction, SkillsViewStateInfo } from "./shared/settings";
import { homeSkillsPath } from "./settings-utils";

export class HoomanSkillsPanel implements vscode.Disposable {
  static readonly viewType = "hooman.skillsPanel";

  readonly #registry = new Registry(dirname(homeSkillsPath()));
  readonly #context: vscode.ExtensionContext;
  #panel: vscode.WebviewPanel | undefined;
  #state: SkillsViewStateInfo = {
    homePath: homeSkillsPath(),
    installed: [],
    query: "",
    results: [],
    searched: false,
    busy: false,
  };

  constructor(context: vscode.ExtensionContext) {
    this.#context = context;
  }

  dispose(): void {
    this.#panel?.dispose();
    this.#panel = undefined;
  }

  async show(): Promise<void> {
    if (this.#panel) {
      this.#panel.reveal(vscode.ViewColumn.Active, false);
      await this.#onMessage({ type: "refresh" });
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      HoomanSkillsPanel.viewType,
      "Hooman Skills",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.#context.extensionUri, "media"),
        ],
      },
    );
    this.#panel = panel;
    panel.webview.html = this.#html(panel.webview);
    panel.onDidDispose(() => {
      this.#panel = undefined;
    });
    panel.webview.onDidReceiveMessage(
      (message: { type: string; action?: SkillsViewAction }) => {
        if (message.type === "ready") {
          void this.#postState();
          return;
        }
        void this.#onMessage(message.action);
      },
    );
    await this.#onMessage({ type: "refresh" });
  }

  async #onMessage(action: SkillsViewAction | undefined): Promise<void> {
    if (!action || this.#state.busy) return;
    this.#state.error = undefined;
    this.#state.notice = undefined;
    try {
      switch (action.type) {
        case "refresh":
          await this.#withBusy("Loading installed skills…", () =>
            this.#refresh(),
          );
          return;
        case "search": {
          const query = action.query.trim();
          this.#state.results = [];
          this.#state.query = query;
          this.#state.searched = query.length >= 2;
          if (query.length < 2) {
            this.#state.results = [];
            this.#state.busy = false;
            this.#state.busyMessage = undefined;
            await this.#postState();
            return;
          }
          await this.#withBusy(`Searching “${query}”…`, async () => {
            this.#state.results = await this.#registry.search(query);
          });
          return;
        }
        case "describeSkill": {
          const result = this.#state.results.find(
            (item) => item.slug === action.slug,
          );
          if (!result) return;
          await this.#withBusy("Loading description…", async () => {
            result.description = await this.#registry.describe(result);
          });
          return;
        }
        case "installSource":
        case "installSearchResult": {
          const result =
            action.type === "installSearchResult"
              ? this.#state.results.find((item) => item.slug === action.slug)
              : undefined;
          const source =
            action.type === "installSource"
              ? action.source.trim()
              : result?.slug;
          if (!source) throw new Error("Choose a skill or enter a source.");
          await this.#withBusy("Installing skill…", async () => {
            await this.#registry.install(source);
            await this.#refresh();
            this.#state.notice = result
              ? "Installed " + result.name + "."
              : "Installation complete.";
          });
          return;
        }
        case "remove":
          if (
            !this.#state.installed.some((item) => item.folder === action.folder)
          )
            return;
          if (
            !(await confirmModal(
              `Remove skill "${action.displayName}"?`,
              "This removes the installed skill from ~/.hooman/skills.",
              "Remove",
            ))
          ) {
            return;
          }
          await this.#withBusy(`Removing ${action.displayName}…`, async () => {
            await this.#registry.delete(action.folder);
            await this.#refresh();
            this.#state.notice = "Removed " + action.displayName + ".";
          });
          return;
        case "openSkill":
          if (!this.#state.installed.some((item) => item.path === action.path))
            return;
          await vscode.window.showTextDocument(vscode.Uri.file(action.path), {
            preview: false,
          });
          return;
      }
    } catch (error) {
      this.#state.error =
        error instanceof Error ? error.message : String(error);
      await this.#postState();
    }
  }

  async #withBusy(message: string, fn: () => Promise<void>): Promise<void> {
    this.#state.busy = true;
    this.#state.busyMessage = message;
    await this.#postState();
    try {
      await fn();
    } finally {
      this.#state.busy = false;
      this.#state.busyMessage = undefined;
      await this.#postState();
    }
  }

  async #refresh(): Promise<void> {
    this.#state.installed = (await this.#registry.list()).map((item) => ({
      ...item,
      folder: basename(dirname(item.path)),
    }));
  }

  async #postState(): Promise<void> {
    if (!this.#panel) return;
    await this.#panel.webview.postMessage({
      type: "route",
      route: "/skills",
    } satisfies OutboundMessage);
    await this.#panel.webview.postMessage({
      type: "skillsViewState",
      state: this.#state,
    } satisfies OutboundMessage);
  }

  #html(webview: vscode.Webview): string {
    const mediaRoot = vscode.Uri.joinPath(this.#context.extensionUri, "media");
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(mediaRoot, "chat.css"),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(mediaRoot, "chat.js"),
    );
    const nonce = String(Date.now()) + Math.random().toString(36).slice(2);
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${styleUri}" rel="stylesheet">
  <title>Hooman Skills</title>
</head>
<body data-route="/skills">
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
