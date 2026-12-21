import type { Command } from "commander";

/**
 * Grace period after cleanup before the process is force-exited. Long enough for
 * buffered stdout/stderr to flush (e.g. when output is piped), short enough that
 * exit never feels like a hang.
 */
const FORCE_EXIT_GRACE_MS = 250;

/**
 * Ends the CLI with the given code. Prefers a natural event-loop drain, but if
 * lingering handles (commonly MCP HTTP/SSE keep-alive sockets or stdio children)
 * keep the loop alive, force-exits after a short grace period so shutdown never
 * hangs. The timer is unref'd so a clean run still exits immediately.
 */
export function finalizeExit(code: number): void {
  process.exitCode = code;
  const timer = setTimeout(() => process.exit(code), FORCE_EXIT_GRACE_MS);
  timer.unref?.();
}

export function terminalNotificationsEnabled(program: Command) {
  return Boolean(
    !program.opts().quiet &&
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    !process.env.CI &&
    !process.env.SSH_CONNECTION &&
    !process.env.SSH_TTY,
  );
}
