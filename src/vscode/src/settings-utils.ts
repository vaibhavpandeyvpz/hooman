import { trustedWorkspaceRoots } from "./workspace-trust";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as vscode from "vscode";
import { resolveHoomanLaunch } from "./cli-launch";
import { scopeForPath, loadMcpDocument } from "./settings-document";

export * from "./settings-document";
const execFileAsync = promisify(execFile);
export function loadMcpState(path: string, text: string) {
  return loadMcpDocument(
    path,
    text,
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    trustedWorkspaceRoots(),
  );
}
/** Use the project directory for relative stdio commands. */
function mcpAuthCwd(mcpPath: string): string {
  if (scopeForPath(mcpPath) === "project") {
    return dirname(dirname(resolve(mcpPath)));
  }
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? homedir();
}

export async function runMcpServerAction(
  name: string,
  mcpPath: string,
  action: "authenticate" | "testServer",
): Promise<void> {
  const test = action === "testServer";
  const invocation = await resolveHoomanLaunch(
    test
      ? ["mcp", "status", "--file", mcpPath, "--test", name]
      : ["mcp", "auth", name, "--file", mcpPath],
  );
  const title = "Hooman · " + (test ? "Testing " : "Signing in to ") + name;
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title,
        cancellable: true,
      },
      async (_progress, token) => {
        const controller = new AbortController();
        const subscription = token.onCancellationRequested(() =>
          controller.abort(),
        );
        try {
          const { stdout } = await execFileAsync(
            invocation.command,
            invocation.args,
            {
              cwd: mcpAuthCwd(mcpPath),
              env: {
                ...invocation.env,
                HOOMAN_X_VSCODE_TRUSTED_FOLDERS: JSON.stringify(
                  trustedWorkspaceRoots(),
                ),
              },
              maxBuffer: 10 * 1024 * 1024,
              signal: controller.signal,
            },
          );
          if (test) {
            const result = stdout.trim().split("\n").at(-1);
            if (!result?.startsWith("Connected to " + name + " · "))
              throw new Error("Unexpected MCP response");
            void vscode.window.showInformationMessage(result);
          }
        } finally {
          subscription.dispose();
        }
      },
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return;
    }
    void vscode.window.showErrorMessage(
      test
        ? "Could not connect to " +
            name +
            ". Check the server configuration and credentials."
        : `Hooman: failed to authenticate MCP server “${name}”: ${describeCliError(error)}`,
    );
  }
}

function describeCliError(error: unknown): string {
  const stderr =
    error && typeof error === "object" && "stderr" in error
      ? String((error as { stderr: unknown }).stderr)
      : "";
  const match = stderr.match(/^\s*Error: (.+)$/m);
  if (match?.[1]) {
    return match[1].trim();
  }
  return error instanceof Error ? error.message : String(error);
}

export async function openTextFile(path: string): Promise<vscode.TextEditor> {
  const document = await vscode.workspace.openTextDocument(path);
  return vscode.window.showTextDocument(document, { preview: false });
}

export function ensureFile(path: string, scaffold: string): void {
  if (!existsSync(path)) {
    vscode.workspace.fs.createDirectory(vscode.Uri.file(dirname(path))).then(
      () =>
        vscode.workspace.fs.writeFile(
          vscode.Uri.file(path),
          Buffer.from(scaffold, "utf8"),
        ),
      () => undefined,
    );
  }
}
