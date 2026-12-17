import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export function hoomanHomePath(): string {
  const override = process.env.HOOMAN_HOME?.trim();
  return override || join(homedir(), ".hooman");
}

// VS Code can lowercase the Windows drive letter in Uri.fsPath.
export function scopeForPath(path: string): "global" | "project" {
  return relative(hoomanHomePath(), dirname(resolve(path))) === ""
    ? "global"
    : "project";
}
