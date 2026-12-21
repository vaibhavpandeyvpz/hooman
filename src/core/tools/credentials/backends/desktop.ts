import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const desktopTargetSchema = z.strictObject({
  ref: z
    .string()
    .regex(/^@[\w-]+:e\d+$/)
    .describe("Qualified field ref from an Agent Desktop snapshot."),
  action: z.enum(["type", "set-value"]).default("type"),
  session: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Session used to take the snapshot. It must have been started with --no-trace.",
    ),
});

const executableName =
  process.platform === "win32"
    ? `agent-desktop-win32-${process.arch}.exe`
    : "agent-desktop";

export async function resolveAgentDesktopExecutable(): Promise<
  string | undefined
> {
  try {
    const manifest = import.meta.resolve("agent-desktop/package.json");
    const binary = join(
      dirname(fileURLToPath(manifest)),
      "bin",
      executableName,
    );
    await access(binary, constants.X_OK);
    return binary;
  } catch {
    return undefined;
  }
}

const execFileAsync = promisify(execFile);
const sessionListSchema = z.object({
  ok: z.literal(true),
  data: z.object({
    sessions: z.array(
      z.object({
        session_id: z.string(),
        trace: z.string(),
        ended_at: z.unknown(),
      }),
    ),
  }),
});

type DesktopTarget = z.infer<typeof desktopTargetSchema>;

export async function fillDesktopCredential(
  target: DesktopTarget,
  value: Buffer,
  cwd: string,
  signal: AbortSignal,
) {
  const command = await resolveAgentDesktopExecutable();
  if (!command) return { status: "desktop_unavailable" } as const;
  const session =
    target.session ?? (process.env.AGENT_DESKTOP_SESSION || undefined);
  if (session) {
    try {
      const { stdout } = await execFileAsync(command, ["session", "list"], {
        cwd,
        signal,
        windowsHide: true,
        maxBuffer: 256 * 1024,
      });
      const result = sessionListSchema.parse(JSON.parse(stdout));
      const selected = result.data.sessions.find(
        (entry) => entry.session_id === session,
      );
      if (selected?.trace !== "off" || selected.ended_at != null)
        return { status: "desktop_session_requires_no_trace" } as const;
    } catch {
      signal.throwIfAborted();
      return { status: "desktop_unavailable" } as const;
    }
  }
  signal.throwIfAborted();
  const args = [
    ...(session ? ["--session", session] : []),
    target.action,
    target.ref,
    "--stdin",
  ];
  const child = spawn(command, args, {
    cwd,
    shell: false,
    stdio: ["pipe", "ignore", "ignore"],
    signal,
    killSignal: "SIGKILL",
    windowsHide: true,
  });
  let unavailable = false;
  const exited = new Promise<boolean>((resolve) => {
    child.on("error", (error: NodeJS.ErrnoException) => {
      unavailable = error.code === "ENOENT";
    });
    child.once("close", (code) => resolve(code === 0));
  });
  const [sent, succeeded] = await Promise.all([
    pipeline(Readable.from([value]), child.stdin, { signal }).then(
      () => true,
      () => false,
    ),
    exited,
  ]);
  return {
    status: unavailable
      ? "desktop_unavailable"
      : sent && succeeded
        ? "succeeded"
        : "failed",
  } as const;
}
