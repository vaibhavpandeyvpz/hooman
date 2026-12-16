import { exec } from "node:child_process";
import { tool, type ToolContext } from "@strands-agents/sdk";
import { z } from "zod";
import { getCwd } from "../../utils/cwd-context.js";
import { desktopTargetSchema, fillDesktopCredential } from "./desktop.js";
import {
  fillBrowserCredential,
  browserTargetSchema,
} from "./playwright/tools.js";

const source = {
  secret_cmd: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Trusted local shell command that emits exactly one credential to stdout. Use references only; never put a literal secret in the command.",
    ),
};

function readSecretCommand(command: string, cwd: string, signal: AbortSignal) {
  return new Promise<Buffer | undefined>((resolve) => {
    const child = exec(
      command,
      {
        cwd,
        encoding: "buffer",
        maxBuffer: 256 * 1024,
        windowsHide: true,
        signal,
        killSignal: "SIGKILL",
      },
      (error, stdout, stderr) => {
        stderr.fill(0);
        if (error || signal.aborted) {
          stdout.fill(0);
          resolve(undefined);
        } else {
          resolve(stdout);
        }
      },
    );
    child.stdin?.end();
  });
}

async function withCredential<T extends { status: string }>(
  command: string,
  cwd: string,
  context: ToolContext | undefined,
  consume: (value: Buffer, signal: AbortSignal) => Promise<T>,
) {
  const cancel = context?.cancelSignal ?? context?.agent.cancelSignal;
  const deadline = AbortSignal.timeout(30_000);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  let value: Buffer | undefined;
  try {
    signal.throwIfAborted();
    value = await readSecretCommand(command, cwd, signal);
    signal.throwIfAborted();
    if (!value) return { status: "secret_command_failed" } as const;
    const result = await consume(value, signal);
    signal.throwIfAborted();
    return result;
  } catch {
    // Command output and errors must stay out of tool results.
  } finally {
    value?.fill(0);
  }
  if (cancel?.aborted) return { status: "cancelled" } as const;
  if (deadline.aborted) return { status: "timed_out" } as const;
  return { status: "failed" } as const;
}

export function createFillCredentialsBrowserTool() {
  return tool({
    name: "fill_credentials_browser",
    description:
      "Privately run a credential-producing command and fill a target or type into the focused element in an existing Playwright CLI session. Returns only status. Load hooman-credentials first.",
    inputSchema: z.strictObject({ ...source, browser: browserTargetSchema }),
    callback: ({ secret_cmd, browser }, context) =>
      withCredential(secret_cmd, getCwd(), context, async (value, signal) => {
        let text: string;
        try {
          text = new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(value);
        } catch {
          return { status: "invalid_secret_output" } as const;
        }
        return fillBrowserCredential(browser, text, signal);
      }),
  });
}

export function createFillCredentialsDesktopTool() {
  return tool({
    name: "fill_credentials_desktop",
    description:
      "Privately run a credential-producing command and send its output to an Agent Desktop field by qualified ref over stdin. Returns only status. Load hooman-credentials first.",
    inputSchema: z.strictObject({ ...source, desktop: desktopTargetSchema }),
    callback: ({ secret_cmd, desktop }, context) => {
      const cwd = getCwd();
      return withCredential(secret_cmd, cwd, context, (value, signal) =>
        fillDesktopCredential(desktop, value, cwd, signal),
      );
    },
  });
}
