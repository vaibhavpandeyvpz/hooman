import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { getCwd } from "../../../utils/cwd-context.js";
import { findWorkspace, findSocket, runPlaywrightCode } from "./client.js";

const sessionName = z.string().regex(/^[\w-]{1,64}$/);

export const browserTargetSchema = z
  .object({
    action: z.enum(["fill", "type"]).default("fill"),
    session: sessionName
      .optional()
      .describe(
        "Existing Playwright CLI session. Omit to use PLAYWRIGHT_CLI_SESSION or default.",
      ),
    target: z
      .string()
      .optional()
      .describe(
        "Element reference or Playwright selector for fill. Type uses the focused element.",
      ),
    submit: z
      .boolean()
      .optional()
      .describe(
        "Press Enter after entering the credential, only if authorized.",
      ),
  })
  .refine(
    ({ action, target }) =>
      action === "type" ? target === undefined : !!target,
    "Fill requires a target; type uses the focused element.",
  );

type BrowserTarget = z.infer<typeof browserTargetSchema>;

export async function fillBrowserCredential(
  target: BrowserTarget,
  value: string,
  signal: AbortSignal,
) {
  const session = sessionName.safeParse(
    target.session ?? (process.env.PLAYWRIGHT_CLI_SESSION || "default"),
  );
  if (!session.success) return { status: "browser_unavailable" } as const;
  const workspace = await findWorkspace();
  const socket = await findSocket(workspace, session.data);
  if (!socket) return { status: "browser_unavailable" } as const;
  signal.throwIfAborted();

  // Pass a one-shot loopback URL to run-code, not the secret. The daemon's generated code never contains the value.
  const token = `/${randomUUID()}`;
  let delivered = false;
  const server = createServer((request, response) => {
    if (
      request.method !== "POST" ||
      request.url !== token ||
      delivered ||
      signal.aborted
    ) {
      response.writeHead(404).end();
      return;
    }
    delivered = true;
    response
      .writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(value);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 0 }, resolve);
    });
    signal.throwIfAborted();
    const { port } = server.address() as AddressInfo;
    const operation =
      target.action === "type"
        ? `await page.keyboard.type(credential); ${target.submit ? 'await page.keyboard.press("Enter");' : ""}`
        : `const target = ${JSON.stringify(target.target)};
        const locator = /^(f\\d+)?e\\d+$/.test(target) ? page.getByRef(target) : page.locator(target);
        await locator.fill(credential); ${target.submit ? 'await locator.press("Enter");' : ""}`;
    const code = `async page => {
      const response = await fetch(${JSON.stringify(`http://127.0.0.1:${port}${token}`)}, { method: "POST", redirect: "error", signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("Credential unavailable");
      const credential = await response.text();
      ${operation}
      return true;
    }`;
    const ok = await runPlaywrightCode(socket, getCwd(), code, signal);
    signal.throwIfAborted();
    return { status: ok && delivered ? "succeeded" : "failed" } as const;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
