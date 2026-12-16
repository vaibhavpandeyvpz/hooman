import { exec } from "node:child_process";
import { tool, type ToolContext } from "@strands-agents/sdk";
import { z } from "zod";
import { getCwd } from "../../utils/cwd-context.js";
import { browserTargetSchema, fillBrowserCredential } from "./browser.js";
import { desktopTargetSchema, fillDesktopCredential } from "./desktop.js";
import { retrieveSecret, secretNameSchema } from "../../utils/secrets.js";

const secretParts = z.tuple([secretNameSchema, secretNameSchema]);

const source = {
  secret_name: z
    .string()
    .refine(
      (name) => secretParts.safeParse(name.split("--")).success,
      "Expected service--name.",
    )
    .describe(
      "Qualified secret name returned by the saving tool, e.g. ask_user--github_token.",
    )
    .optional(),
  secret_cmd: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Trusted local shell command that emits exactly one credential to stdout. Use references only; never put a literal secret in the command.",
    ),
};

type Source = { secret_name?: string; secret_cmd?: string };

function hasOneSource(input: Source) {
  return (input.secret_name === undefined) !== (input.secret_cmd === undefined);
}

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
  source: Source,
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
    value = source.secret_name
      ? await retrieveSecret(
          ...secretParts.parse(source.secret_name.split("--")),
        )
      : await readSecretCommand(source.secret_cmd!, cwd, signal);
    signal.throwIfAborted();
    if (!value)
      return {
        status: source.secret_name
          ? "secret_unavailable"
          : "secret_command_failed",
      } as const;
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

export function createFillSecretBrowserTool() {
  return tool({
    name: "fill_secret_browser",
    description:
      "Privately use either a saved secret_name or a trusted secret_cmd to fill a field in an existing Agent Browser session. Does not submit or save the credential. Returns only status. Load hooman-credentials first.",
    inputSchema: z
      .strictObject({ ...source, browser: browserTargetSchema })
      .refine(hasOneSource, "Supply exactly one of secret_name or secret_cmd."),
    callback: ({ browser, ...source }, context) => {
      const cwd = getCwd();
      return withCredential(source, cwd, context, (value, signal) =>
        fillBrowserCredential(browser, value, cwd, signal),
      );
    },
  });
}

export function createFillSecretDesktopTool() {
  return tool({
    name: "fill_secret_desktop",
    description:
      "Privately use either a saved secret_name or a trusted secret_cmd to send the credential to an Agent Desktop field by qualified ref over stdin. Returns only status. Load hooman-credentials first.",
    inputSchema: z
      .strictObject({ ...source, desktop: desktopTargetSchema })
      .refine(hasOneSource, "Supply exactly one of secret_name or secret_cmd."),
    callback: ({ desktop, ...source }, context) => {
      const cwd = getCwd();
      return withCredential(source, cwd, context, (value, signal) =>
        fillDesktopCredential(desktop, value, cwd, signal),
      );
    },
  });
}
