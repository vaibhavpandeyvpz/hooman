import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { app } from "electron";
import { userInfo } from "node:os";
import { join } from "node:path";
import type { IPty } from "node-pty";
import type { TerminalEvent, TerminalRequest } from "../shared/ipc-contract.js";

const require = createRequire(import.meta.url);
type Session = {
  projectId: string;
  pty: IPty;
  pending: number;
  paused: boolean;
};
const sessions = new Map<string, Session>();

function kill(id: string, session: Session) {
  sessions.delete(id);
  try {
    session.pty.kill();
  } catch {
    // The process can exit between a close request and its exit event.
  }
}

export function closeTerminals(projectId?: string) {
  for (const [id, session] of sessions)
    if (!projectId || projectId === session.projectId) kill(id, session);
}

export function terminalAction(
  request: TerminalRequest,
  cwd: string,
  send: (event: TerminalEvent) => void,
) {
  const { id, projectId } = request;
  const current = sessions.get(id);
  if (request.type === "start") {
    if (current) throw Error("Terminal already exists.");
    // Keep the native binding optional at app startup. Shell and directory
    // come from the host and open project, never a renderer-supplied command.
    // On Windows the ConPTY worker thread also needs a real filesystem path.
    const windows = process.platform === "win32";
    const binding = windows
      ? require.resolve("node-pty").replace("app.asar\\", "app.asar.unpacked\\")
      : "node-pty";
    const { spawn } = require(binding) as typeof import("node-pty");
    const env = { ...process.env };
    let shell: string;
    if (windows) {
      const pwsh = join(
        env.ProgramFiles || "C:\\Program Files",
        "PowerShell",
        "7",
        "pwsh.exe",
      );
      if (existsSync(pwsh)) shell = pwsh;
      else {
        shell = join(
          env.SystemRoot || "C:\\Windows",
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe",
        );
        // A parent running PowerShell Core may omit the Windows PowerShell
        // user module directory, including modules imported by the profile.
        const modules = join(
          app.getPath("documents"),
          "WindowsPowerShell",
          "Modules",
        );
        if (env.PSModulePath && !env.PSModulePath.split(";").includes(modules))
          env.PSModulePath = modules + ";" + env.PSModulePath;
      }
    } else shell = env.SHELL || userInfo().shell || "/bin/sh";
    for (const key of [
      "ELECTRON_RUN_AS_NODE",
      "HOOMAN_DESKTOP_NODE",
      "HOOMAN_DESKTOP_DEV_SERVER_URL",
      "GOOGLE_API_KEY",
    ])
      delete env[key];
    const pty = spawn(
      shell,
      windows ? ["-NoLogo"] : process.platform === "darwin" ? ["-l"] : [],
      {
        cwd,
        cols: request.cols,
        rows: request.rows,
        name: "xterm-256color",
        env: {
          ...env,
          TERM: "xterm-256color",
          COLORTERM: "truecolor",
          TERM_PROGRAM: "Hooman",
        },
      },
    );
    const session: Session = { projectId, pty, pending: 0, paused: false };
    sessions.set(id, session);
    pty.onData((data) => {
      if (!data || sessions.get(id) !== session) return;
      // xterm acknowledges each chunk only after parsing it. Bound the
      // amount queued across IPC even when the terminal is hidden.
      session.pending += data.length;
      if (!session.paused && session.pending > 256 * 1024) {
        session.paused = true;
        pty.pause();
      }
      send({ id, data });
    });
    pty.onExit(({ exitCode }) => {
      if (sessions.get(id) !== session) return;
      sessions.delete(id);
      send({ id, exitCode });
    });
    return;
  }
  if (!current || current.projectId !== projectId) return;
  switch (request.type) {
    case "input":
      current.pty.write(request.data);
      break;
    case "resize":
      current.pty.resize(request.cols, request.rows);
      break;
    case "ack":
      current.pending = Math.max(0, current.pending - request.length);
      if (current.paused && current.pending < 64 * 1024) {
        current.paused = false;
        current.pty.resume();
      }
      break;
    case "kill":
      kill(id, current);
  }
}
