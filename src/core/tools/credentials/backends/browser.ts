import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const browserTargetSchema = z.strictObject({
  target: z
    .string()
    .min(1)
    .describe("Agent Browser selector or snapshot ref of the field to fill."),
  session: z
    .string()
    .min(1)
    .optional()
    .describe("Agent Browser session containing the field."),
});

type BrowserTarget = z.infer<typeof browserTargetSchema>;

export async function fillBrowserCredential(
  target: BrowserTarget,
  value: Buffer,
  cwd: string,
  signal: AbortSignal,
) {
  let launcher: string;
  try {
    launcher = fileURLToPath(
      import.meta.resolve("agent-browser/bin/agent-browser.js"),
    );
  } catch {
    return { status: "browser_unavailable" } as const;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      value,
    );
  } catch {
    return { status: "invalid_secret_output" } as const;
  }
  signal.throwIfAborted();
  const args = [
    launcher,
    ...(target.session ? ["--session", target.session] : []),
    "batch",
    "--json",
    "--omit-command",
    "--bail",
  ];
  const input = JSON.stringify([["fill", target.target, "--", text]]);
  const succeeded = await new Promise<boolean>((resolve) => {
    const child = execFile(
      process.execPath,
      args,
      { cwd, signal, windowsHide: true, maxBuffer: 256 * 1024 },
      (error, stdout) => {
        if (error) return resolve(false);
        try {
          const result = JSON.parse(stdout);
          resolve(
            Array.isArray(result) &&
              result.length === 1 &&
              result[0]?.success === true,
          );
        } catch {
          resolve(false);
        }
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
  signal.throwIfAborted();
  return { status: succeeded ? "succeeded" : "failed" } as const;
}
