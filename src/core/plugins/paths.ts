import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function contained(root: string, path: string): string {
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep))
    throw Error("Path escapes its root");
  return path;
}

export function checked(root: string, path: string): string {
  return contained(root, realpathSync(contained(root, path)));
}

export function executable(root: string, command: string) {
  if (command.includes("\0")) throw Error("Invalid executable");
  if (command.startsWith("./")) {
    const path = checked(root, resolve(root, command));
    if (!statSync(path).isFile()) throw Error("Expected an executable file");
    return path;
  }
  if (!/^[^\s/\\:]+$/.test(command) || command === "." || command === "..")
    throw Error("Expected a bare executable or ./path");
  return command;
}
