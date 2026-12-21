import { lstat, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileDiff, SessionUpdate } from "../shared/session-types.js";

// Authorize undo from the agent's actual diff. The renderer can name a pending
// change but never supplies replacement bytes or chooses whether to delete.
export class PendingEdits {
  #files = new Map<string, FileDiff>();

  #turns = new Map<string, Map<string, FileDiff>>();
  #current?: Map<string, FileDiff>;
  list() {
    return [...this.#files.values()];
  }
  begin(id: string) {
    if (this.#turns.has(id)) return;
    this.#current = new Map();
    this.#turns.set(id, this.#current);
  }
  track(update: SessionUpdate) {
    if (
      update.sessionUpdate !== "tool_call_update" &&
      update.sessionUpdate !== "tool_call"
    )
      return;
    for (const diff of update.content ?? []) {
      if (diff.type !== "diff") continue;
      const turn = this.#current?.get(diff.path);
      this.#current?.set(diff.path, {
        path: diff.path,
        oldText:
          turn && turn.newText === diff.oldText
            ? turn.oldText
            : (diff.oldText ?? null),
        newText: diff.newText,
      });
      const prior = this.#files.get(diff.path);
      const oldText =
        prior && prior.newText === diff.oldText
          ? prior.oldText
          : (diff.oldText ?? null);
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
      await this.#restore(cwd, edit, () => this.#files.get(target) === edit);
      for (const turn of this.#turns.values()) turn.delete(target);
    }
    if (this.#files.get(target) === edit) this.#files.delete(target);
  }
  async #restore(
    cwd: string,
    edit: FileDiff,
    valid: () => boolean,
    checkOnly = false,
  ) {
    const target = edit.path;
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
    if ((await readFile(canonical, "utf8")) !== edit.newText || !valid()) {
      throw new Error(
        "The file changed since this edit. Review it before undoing.",
      );
    }
    if (checkOnly) return;
    if (edit.oldText === null) await unlink(canonical);
    else await writeFile(canonical, edit.oldText, "utf8");
  }
  async rewind(cwd: string, id: string, rewindHistory: () => Promise<boolean>) {
    const keys = [...this.#turns.keys()];
    if (!this.#turns.has(id))
      throw Error("Only turns from this run can be reverted.");
    const turns = keys.slice(keys.indexOf(id));
    const changes = new Map<string, FileDiff>();
    for (const key of turns)
      for (const edit of this.#turns.get(key)!.values()) {
        const prior = changes.get(edit.path);
        if (prior && prior.newText !== edit.oldText)
          throw Error("Intervening edits prevent reverting this file.");
        changes.set(
          edit.path,
          prior ? { ...edit, oldText: prior.oldText } : edit,
        );
      }
    for (const edit of changes.values())
      await this.#restore(cwd, edit, () => true, true);
    if (!(await rewindHistory()))
      throw Error("This turn can no longer be reverted.");
    for (const key of turns) this.#turns.delete(key);
    this.#current = undefined;
    for (const edit of changes.values()) {
      await this.#restore(cwd, edit, () => true);
      const pending = this.#files.get(edit.path);
      if (pending && edit.oldText !== null && pending.oldText !== edit.oldText)
        this.#files.set(edit.path, { ...pending, newText: edit.oldText });
      else this.#files.delete(edit.path);
    }
  }
}
