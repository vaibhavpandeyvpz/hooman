import type { Entry, VaultAction, VaultResult } from "./shared/vault";

export async function performVaultAction(
  action: VaultAction,
  {
    run,
    copy,
    confirmDelete,
    ask,
  }: {
    run: (args: string[], value?: string) => Promise<string>;
    copy: (value: string) => PromiseLike<void>;
    confirmDelete: (message: string, detail: string) => PromiseLike<boolean>;
    ask: (title: string) => PromiseLike<string | undefined>;
  },
): Promise<VaultResult> {
  const { store, type } = action;
  if (store !== "passwd" && store !== "secret") throw new Error();
  const password = store === "passwd";
  const label = password ? "password" : "secret";
  switch (type) {
    case "list": {
      if (!password) {
        const names = await run(["secret", "list"]);
        return {
          entries: names
            .split(/\r?\n/)
            .filter(Boolean)
            .map((name) => ({ name })),
        };
      }
      const rows: Entry[] = JSON.parse(await run(["passwd", "list", "--json"]));
      return {
        entries: rows.map(({ name, username, app }) => ({
          name,
          username,
          app,
        })),
      };
    }
    case "reference": {
      if (password || /[{}]/.test(action.name)) throw new Error();
      await copy("${secret:" + action.name + "}");
      return {
        notice: "Copied the config reference. The secret stays in the vault.",
      };
    }
    case "copy": {
      const value = await run([store, "get", "--", action.name]);
      if (!value) throw new Error();
      await copy(value);
      return { notice: "Copied to the system clipboard." };
    }
    case "delete":
      if (
        !(await confirmDelete(
          `Delete ${label} “${action.name}”?`,
          "This permanently removes the entry from Hooman’s store.",
        ))
      )
        return {};
      await run([store, "delete", "--", action.name]);
      return { saved: true, notice: "Entry deleted." };
    case "create":
    case "update": {
      const { name, username, app } = action.entry;
      const args: string[] = [store, type];
      const replace = type === "create" || !password || action.replace;
      if (password) {
        if (username) args.push("--username=" + username);
        else if (type === "update") args.push("--clear-username");
        if (app) args.push("--app=" + app);
        else if (type === "update") args.push("--clear-app");
        if (type === "update" && replace) args.push("--password");
      }
      let value: string | undefined;
      if (replace) {
        value = await ask(`New ${label} for ${name}`);
        if (value === undefined) return {};
      }
      await run([...args, "--", name], value);
      return { saved: true, notice: "Entry saved." };
    }
  }
}
