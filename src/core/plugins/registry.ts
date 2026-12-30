import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
} from "node:fs";
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { lock } from "proper-lockfile";
import { z } from "zod";
import { basePath } from "../utils/paths.js";
import { getCwd } from "../utils/cwd-context.js";
import { findGitRoot } from "../utils/discover-files.js";
import { contained } from "./paths.js";
import { loadPlugin, type Plugin } from "./loader.js";

const installation = z.strictObject({
  name: z.string(),
  version: z.string().optional(),
  displayName: z.string().optional(),
  source: z.string(),
  subdir: z.string(),
  commit: z.string().optional(),
  project: z.string().optional(),
  enabled: z.boolean(),
  snapshot: z.uuid(),
  instance: z.uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export type InstalledPlugin = z.infer<typeof installation>;
const registry = z.strictObject({
  version: z.literal(1),
  plugins: z.array(installation),
});
const git = promisify(execFile);

function digest(root: string) {
  const hash = createHash("sha256");
  function visit(path: string) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const child of readdirSync(path).sort()) visit(join(path, child));
    } else if (stat.isFile()) {
      hash.update(
        JSON.stringify([relative(root, path), stat.size, stat.mode & 0o111]),
      );
      hash.update(readFileSync(path));
    } else throw Error("Unsupported link or special file in plugin snapshot");
  }
  visit(root);
  return hash.digest("hex");
}

function sourceLocation(input: string) {
  if (existsSync(input)) return realpathSync(input);
  if (/^[\w.-]+\/[\w.-]+$/.test(input)) input = "https://github.com/" + input;
  if (!input.startsWith("https://"))
    throw Error("Expected a local directory, owner/repo or HTTPS Git URL.");
  const url = new URL(input);
  if (url.username || url.password || url.search || url.hash)
    throw Error(
      "Use an HTTPS repository URL without credentials, query or fragment.",
    );
  return url.href;
}

async function fromSource<T>(
  source: string,
  subdir: string,
  read: (root: string, commit?: string) => Promise<T>,
) {
  if (!source.startsWith("https://")) {
    const root = realpathSync(source);
    return read(contained(root, realpathSync(resolve(root, subdir))));
  }
  const dir = await mkdtemp(join(tmpdir(), "hooman-plugin-"));
  try {
    const options = {
      windowsHide: true,
      timeout: 120000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_ALLOW_PROTOCOL: "https",
      },
    };
    await git(
      "git",
      ["clone", "--depth", "1", "--no-tags", "--", source, dir],
      options,
    );
    const { stdout } = await git(
      "git",
      ["-C", dir, "rev-parse", "HEAD"],
      options,
    );
    const root = realpathSync(dir);
    return await read(
      contained(root, realpathSync(resolve(root, subdir))),
      stdout.trim(),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export class PluginRegistry {
  private readonly home = resolve(basePath(), "plugins");
  private readonly file = join(this.home, "registry.json");
  private readonly project: string;
  constructor(cwd = getCwd()) {
    this.project = realpathSync(findGitRoot(cwd));
  }

  private read() {
    if (!existsSync(this.file)) return [];
    return registry.parse(JSON.parse(readFileSync(this.file, "utf8"))).plugins;
  }

  private async change<T>(apply: (plugins: InstalledPlugin[]) => T) {
    await mkdir(this.home, { recursive: true });
    const release = await lock(this.home, { retries: 3 });
    const temp = join(this.home, randomUUID() + ".tmp");
    try {
      const plugins = this.read();
      const result = apply(plugins);
      await writeFile(
        temp,
        JSON.stringify({ version: 1, plugins }, null, 2) + "\n",
        { flag: "wx" },
      );
      await rename(temp, this.file);
      return result;
    } finally {
      // A cleanup error after the atomic rename must not roll back the package
      // referenced by the newly committed registry.
      await release().catch(() =>
        console.warn("Could not release plugin registry lock."),
      );
      await rm(temp, { force: true }).catch(() =>
        console.warn("Could not remove temporary plugin registry file."),
      );
    }
  }

  list() {
    return this.read().filter(
      (item) => !item.project || item.project === this.project,
    );
  }

  get(name: string, project = false) {
    const entry = this.list().find(
      (item) => item.name === name && !!item.project === project,
    );
    if (!entry) throw Error(`Plugin "${name}" is not installed in this scope.`);
    return entry;
  }

  private root(snapshot: string) {
    return join(this.home, "packages", z.uuid().parse(snapshot));
  }

  private data(instance: string) {
    return join(this.home, "data", z.uuid().parse(instance));
  }

  inspect(entry: InstalledPlugin, activate = false) {
    const root = this.root(entry.snapshot);
    if (digest(root) !== entry.digest)
      throw Error(
        `${entry.name}: package changed on disk. Reinstall or update it.`,
      );
    const plugin = loadPlugin(root, {
      dataDirectory: this.data(entry.instance),
      activate,
    });
    if (plugin.manifest.name !== entry.name)
      throw Error("Installed name does not match manifest.");
    return plugin;
  }

  async install(
    input: string,
    options: { project?: boolean; subdir?: string; trust?: boolean } = {},
  ) {
    return this.stage(
      sourceLocation(input),
      options.subdir ?? ".",
      options.project,
      options.trust,
    );
  }

  async update(name: string, project = false, trust = false) {
    const old = this.get(name, project);
    return this.stage(old.source, old.subdir, project, trust, old);
  }

  private async stage(
    source: string,
    subdir: string,
    project = false,
    trust = false,
    old?: InstalledPlugin,
  ) {
    const snapshot = randomUUID();
    const root = this.root(snapshot);
    try {
      const result = await fromSource(source, subdir, async (dir, commit) => {
        if (!readdirSync(dir).includes("plugin.json"))
          throw Error("Missing plugin.json at plugin root.");
        // Only ordinary files enter the immutable snapshot. Never follow source links.
        await cp(dir, root, {
          recursive: true,
          filter(path) {
            if (basename(path) === ".git") return false;
            const stat = lstatSync(path);
            return stat.isFile() || stat.isDirectory();
          },
        });
        const instance = old?.instance ?? randomUUID();
        const plugin = loadPlugin(root, {
          dataDirectory: this.data(instance),
          activate: false,
        });
        const { name, version, displayName } = plugin.manifest;
        if (old && name !== old.name)
          throw Error("Update changed plugin name.");
        const hash = digest(root);
        const executable =
          existsSync(join(root, "mcp.json")) ||
          existsSync(join(root, "hooks.json"));
        const enabled =
          (old?.enabled ?? true) &&
          (!executable || trust || hash === old?.digest);
        const entry: InstalledPlugin = {
          name,
          version,
          displayName,
          enabled,
          source,
          subdir,
          commit,
          snapshot,
          instance,
          digest: hash,
          project: project ? this.project : undefined,
        };
        return { entry, plugin };
      });
      await this.change((items) => {
        const index = items.findIndex(
          (item) =>
            item.name === result.entry.name &&
            item.project === result.entry.project,
        );
        if (!old && index >= 0)
          throw Error("Plugin already installed. Use plugin update.");
        if (
          old &&
          (items[index]?.snapshot !== old.snapshot ||
            items[index]?.enabled !== old.enabled)
        )
          throw Error("Plugin changed during update. Try again.");
        if (index < 0) items.push(result.entry);
        else items[index] = result.entry;
      });
      if (old)
        await rm(this.root(old.snapshot), {
          recursive: true,
          force: true,
        }).catch(() =>
          console.warn("Could not remove previous plugin snapshot."),
        );
      return result;
    } catch (error) {
      await rm(root, { recursive: true, force: true });
      throw error;
    }
  }

  async setEnabled(name: string, enabled: boolean, project = false) {
    const entry = this.get(name, project);
    if (enabled) this.inspect(entry);
    await this.change((items) => {
      const item = items.find((row) => row.snapshot === entry.snapshot);
      if (!item) throw Error("Plugin changed. Try again.");
      item.enabled = enabled;
    });
  }

  async uninstall(name: string, project = false) {
    const entry = this.get(name, project);
    await this.change((items) => {
      const index = items.findIndex((row) => row.snapshot === entry.snapshot);
      if (index < 0) throw Error("Plugin changed. Try again.");
      items.splice(index, 1);
    });
    await rm(this.root(entry.snapshot), { recursive: true, force: true });
  }

  resolve(warn: (message: string) => void = console.warn): Plugin[] {
    const plugins: Plugin[] = [];
    const skillNames = new Set<string>();
    const visible = new Map<string, InstalledPlugin>();
    for (const entry of this.list()) {
      if (entry.project || !visible.has(entry.name))
        visible.set(entry.name, entry);
    }
    for (const entry of visible.values()) {
      if (!entry.enabled) continue;
      try {
        const plugin = this.inspect(entry, true);
        plugin.skills = plugin.skills.filter((skill) => {
          if (skillNames.has(skill.name)) {
            warn(`${entry.name}: skipping conflicting skill ${skill.name}`);
            return false;
          }
          skillNames.add(skill.name);
          return true;
        });
        for (const issue of plugin.diagnostics) warn(`${entry.name}: ${issue}`);
        plugins.push(plugin);
      } catch (error) {
        warn(String(error));
      }
    }
    return plugins;
  }
}
