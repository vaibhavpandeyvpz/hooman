import { lstat, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileDiff, SessionUpdate } from "../shared/session-types.js";

// Authorize undo from the agent's actual diff. The renderer can name a pending
// change but never supplies replacement bytes or chooses whether to delete.
export class PendingEdits {
  #files = new Map<string, FileDiff>();

  track(update: SessionUpdate) {
    if (
      update.sessionUpdate !== "tool_call_update" &&
      update.sessionUpdate !== "tool_call"
    )
      return;
    for (const diff of update.content ?? []) {
      if (diff.type !== "diff") continue;
      const prior = this.#files.get(diff.path);
      const oldText =
        prior && prior.newText === diff.oldText ? prior.oldText : diff.oldText;
      this.#files.set(diff.path, {
        path: diff.path,
        oldText,
        newText: diff.newText,
      });
    }
  }

  async resolve(cwd: string, target: string, action: "keep" | "undo") {
    const edit = this.#files.get(target);
    if (!edit) throw new Error("This change is no longer pending.");
    if (action === "undo") {
      const file = path.resolve(cwd, target);
      const canonical = await realpath(file);
      const relative = path.relative(cwd, canonical);
      if (
        !relative ||
        relative === ".." ||
        relative.startsWith(".." + path.sep) ||
        path.isAbsolute(relative) ||
        !(await lstat(file)).isFile()
      ) {
        throw new Error("Only regular files in this project can be restored.");
      }
      if (
        (await readFile(canonical, "utf8")) !== edit.newText ||
        this.#files.get(target) !== edit
      ) {
        throw new Error(
          "The file changed since this edit. Review it before undoing.",
        );
      }
      if (edit.oldText === null) await unlink(canonical);
      else await writeFile(canonical, edit.oldText, "utf8");
    }
    if (this.#files.get(target) === edit) this.#files.delete(target);
  }
}
