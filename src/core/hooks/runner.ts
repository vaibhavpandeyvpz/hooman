import { spawn } from "node:child_process";
import { getCwd } from "../utils/cwd-context.js";
import type { HookEntry, HookEventName } from "./schema.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 16 * 1024;

export type HookPayload = {
  event: HookEventName;
  cwd: string;
  sessionId?: string;
  mode?: string;
  toolName?: string;
  toolInput?: unknown;
  toolOutput?: string;
  attempt?: number;
};

export type HookRunResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

function appendBounded(current: string, chunk: Buffer): string {
  if (current.length >= MAX_OUTPUT_BYTES) {
    return current;
  }
  const text = chunk.toString("utf8");
  const remaining = MAX_OUTPUT_BYTES - current.length;
  return current + text.slice(0, remaining);
}

/**
 * Executes a single hook command with JSON payload piped on stdin and a strict
 * timeout. Works across Windows (cmd/PowerShell) and POSIX shells.
 */
export function runHookCommand(
  entry: HookEntry,
  payload: HookPayload,
): Promise<HookRunResult> {
  const timeoutMs = entry.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cwd = payload.cwd || getCwd();

  return new Promise<HookRunResult>((resolvePromise) => {
    const child = spawn(entry.command, {
      cwd,
      shell: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        HOOMAN_HOOK_EVENT: payload.event,
        HOOMAN_CWD: cwd,
        ...(payload.sessionId ? { HOOMAN_SESSION_ID: payload.sessionId } : {}),
        ...(payload.toolName ? { HOOMAN_TOOL_NAME: payload.toolName } : {}),
      },
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = (exitCode: number | null) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolvePromise({
        exitCode,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        timedOut,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      finish(null);
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = appendBounded(stderr, chunk);
    });
    child.on("error", (error) => {
      stderr = stderr ? `${stderr}\n${error.message}` : error.message;
      finish(1);
    });
    child.on("close", (code) => {
      finish(code);
    });

    try {
      child.stdin?.end(`${JSON.stringify(payload)}\n`);
    } catch {
      // ignore EPIPE if command exits before reading stdin
    }
  });
}
