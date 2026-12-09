import { createHmac, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

/**
 * Verifies an HMAC-SHA256 webhook signature (`sha256=<hex>` or `<hex>`).
 */
export function verifyHmacSignature(
  payload: string | Buffer,
  secret: string,
  signatureHeader: string | undefined,
): boolean {
  if (!secret || !signatureHeader) {
    return false;
  }
  const cleanHeader = signatureHeader.trim().replace(/^sha256=/i, "");
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  const a = Buffer.from(cleanHeader, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export type WebhookDispatch = (event: {
  path: string;
  body: unknown;
  rawBody: string;
}) => Promise<void> | void;

export type WebhookRouteConfig = {
  path: string;
  secret: string;
};

/**
 * Lightweight local HTTP webhook receiver bound to `127.0.0.1` by default,
 * enforcing HMAC-SHA256 signatures before dispatching events to profiles.
 */
export function createWebhookServer(options: {
  routes: readonly WebhookRouteConfig[];
  onEvent: WebhookDispatch;
  host?: string;
  port?: number;
}) {
  const routeMap = new Map(options.routes.map((r) => [r.path, r]));

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    const route = routeMap.get(urlPath);
    if (!route) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Unknown webhook route" }));
      return;
    }

    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const rawBuf = Buffer.concat(chunks);
      const rawBody = rawBuf.toString("utf8");
      const sig =
        (req.headers["x-hooman-signature"] as string | undefined) ??
        (req.headers["x-hub-signature-256"] as string | undefined);
      if (!verifyHmacSignature(rawBuf, route.secret, sig)) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid signature" }));
        return;
      }

      let parsed: unknown = rawBody;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        // leave as text
      }
      await options.onEvent({ path: urlPath, body: parsed, rawBody });
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: true }));
    });
  });

  return {
    server,
    start: () =>
      new Promise<{ host: string; port: number }>((resolve) => {
        const host = options.host ?? "127.0.0.1";
        server.listen(options.port ?? 0, host, () => {
          const addr = server.address();
          const port =
            addr && typeof addr === "object" ? addr.port : (options.port ?? 0);
          resolve({ host, port });
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
