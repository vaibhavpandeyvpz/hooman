import { createHash } from "node:crypto";
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { getCwd } from "../../../utils/cwd-context.js";

export async function findWorkspace(): Promise<string | undefined> {
  let dir = getCwd();
  for (let depth = 0; depth < 10; depth++) {
    if (
      (
        await stat(join(dir, ".playwright")).catch(() => undefined)
      )?.isDirectory()
    )
      return dir;
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

export async function findSocket(
  workspace: string | undefined,
  session: string,
): Promise<string | undefined> {
  const cache =
    process.platform === "darwin"
      ? join(homedir(), "Library", "Caches")
      : process.platform === "linux"
        ? process.env.XDG_CACHE_HOME || join(homedir(), ".cache")
        : process.platform === "win32"
          ? process.env.LOCALAPPDATA
          : undefined;
  const base =
    process.env.PWTEST_DAEMON_SESSION_DIR ??
    (cache && join(cache, "ms-playwright", "daemon"));
  if (!base) return;
  const hashes = workspace
    ? [createHash("sha1").update(workspace).digest("hex").slice(0, 16)]
    : (await readdir(base).catch(() => [])).filter((name) =>
        /^[a-f0-9]{16}$/.test(name),
      );
  let match: string | undefined;
  for (const hash of hashes) {
    const socket = await findRegisteredSocket(base, hash, workspace, session);
    if (!socket) continue;
    if (match) return;
    match = socket;
  }
  return match;
}

async function findRegisteredSocket(
  base: string,
  hash: string,
  workspace: string | undefined,
  session: string,
): Promise<string | undefined> {
  try {
    const config = JSON.parse(
      await readFile(join(base, hash, `${session}.session`), "utf8"),
    );
    const socket = config.socketPath;
    if (
      config.name !== session ||
      config.workspaceDir !== workspace ||
      typeof socket !== "string"
    )
      return;
    if (process.platform === "win32") {
      const userHash = createHash("sha1")
        .update(process.env.USERNAME || process.env.USER || "default")
        .digest("hex")
        .slice(0, 8);
      const expected = String.raw`\\.\pipe\pw-${userHash}-cli-${hash}-${session}`;
      const testDir = process.env.PWTEST_SOCKETS_DIR;
      return socket ===
        (testDir
          ? `${expected}-${createHash("sha1").update(testDir).digest("hex").slice(0, 8)}`
          : expected)
        ? socket
        : undefined;
    }
    if (!isAbsolute(socket)) return;
    const [info, parent] = await Promise.all([
      lstat(socket),
      lstat(dirname(socket)),
    ]);
    const uid = process.getuid?.();
    if (
      info.isSocket() &&
      info.uid === uid &&
      parent.isDirectory() &&
      parent.uid === uid &&
      !(parent.mode & 0o022)
    )
      return socket;
  } catch {
    // Missing or incompatible metadata is not a reason to pick another session.
  }
}

export function runPlaywrightCode(
  path: string,
  cwd: string,
  code: string,
  signal: AbortSignal,
): Promise<boolean> {
  // The CLI daemon uses newline-delimited JSON; its client class is private.
  return new Promise((resolve) => {
    const socket = createConnection({ path, signal });
    socket.setEncoding("utf8");
    let reply = "";
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.on("error", () => finish(false));
    socket.once("close", () => finish(false));
    socket.once("connect", () =>
      socket.write(
        JSON.stringify({
          id: 1,
          method: "run",
          params: { cwd, raw: true, args: { _: ["run-code", code] } },
        }) + "\n",
      ),
    );
    socket.on("data", (chunk: string) => {
      reply += chunk;
      if (reply.length > 1024 * 1024) return finish(false);
      const end = reply.indexOf("\n");
      if (end < 0) return;
      try {
        const message = JSON.parse(reply.slice(0, end));
        finish(
          message.id === 1 &&
            !message.error &&
            typeof message.result?.text === "string" &&
            !message.result.isError,
        );
      } catch {
        finish(false);
      }
    });
  });
}
