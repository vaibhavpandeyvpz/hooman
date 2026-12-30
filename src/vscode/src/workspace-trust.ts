import { realpathSync } from "node:fs";
import * as vscode from "vscode";

// Snapshot live, local workspace folders for each session and editor action.
export function trustedWorkspaceRoots(): string[] {
  if (!vscode.workspace.isTrusted) return [];
  return (vscode.workspace.workspaceFolders ?? []).flatMap(({ uri }) => {
    if (uri.scheme !== "file") return [];
    try {
      return [realpathSync(uri.fsPath)];
    } catch {
      return [];
    }
  });
}
