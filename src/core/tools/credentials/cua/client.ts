import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function varint(value: number): Buffer {
  const bytes: number[] = [];
  while (value >= 128) {
    bytes.push((value & 127) | 128);
    value >>>= 7;
  }
  bytes.push(value);
  return Buffer.from(bytes);
}

function keyboardFrame(text: Buffer): Buffer<ArrayBuffer> {
  // cua.env.v1.KeyboardRequest.type = 2; KeyboardType.text = 1, mode = 2 (KEYSTROKES = 1).
  const textSize = varint(text.length);
  const typeSize = 1 + textSize.length + text.length + 2;
  const messageSize = varint(typeSize);
  const header = Buffer.alloc(5);
  header.writeUInt32BE(1 + messageSize.length + typeSize, 1);
  return Buffer.concat([
    header,
    Buffer.from([0x12]),
    messageSize,
    Buffer.from([0x0a]),
    textSize,
    text,
    Buffer.from([0x10, 1]),
  ]);
}

function grpcSucceeded(body: Buffer): boolean {
  let hasMessage = false;
  for (let offset = 0; offset + 5 <= body.length;) {
    const flag = body[offset];
    const size = body.readUInt32BE(offset + 1);
    const end = offset + 5 + size;
    if (end > body.length) return false;
    if (flag === 0x80) {
      return (
        hasMessage &&
        end === body.length &&
        /(?:^|\r?\n)grpc-status:\s*0\s*(?:\r?\n|$)/i.test(
          body.toString("ascii", offset + 5, end),
        )
      );
    }
    if (flag !== 0 || hasMessage) return false;
    hasMessage = true;
    offset = end;
  }
  return false;
}

export async function connectCua(
  target: string,
  cwd: string,
  signal: AbortSignal,
) {
  let endpoint: URL;
  let token: string | undefined;
  try {
    const { stdout } = await execFileAsync(
      "cua",
      ["sb", "info", "--connection", "--json", "--", target],
      {
        cwd,
        signal,
        windowsHide: true,
        maxBuffer: 256 * 1024,
        encoding: "buffer",
      },
    );
    try {
      const { spacesd } = JSON.parse(stdout.toString("utf8"));
      endpoint = new URL(spacesd.url);
      token = typeof spacesd.token === "string" ? spacesd.token : undefined;
    } finally {
      stdout.fill(0);
    }
    if (
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      (endpoint.protocol !== "https:" &&
        !(
          endpoint.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
        ))
    ) {
      return undefined;
    }
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
  return { endpoint, token };
}

export async function sendCuaKeystrokes(
  { endpoint, token }: NonNullable<Awaited<ReturnType<typeof connectCua>>>,
  value: Buffer,
  signal: AbortSignal,
) {
  endpoint.pathname =
    endpoint.pathname.replace(/\/$/, "") +
    "/cua.env.v1.ComputerService/Keyboard";
  const frame = keyboardFrame(value);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/grpc-web+proto",
        "x-grpc-web": "1",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: frame,
      redirect: "error",
      signal,
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("application/grpc-web")
    ) {
      await response.body?.cancel();
      return { status: "failed" } as const;
    }
    const body = Buffer.from(await response.arrayBuffer());
    try {
      return { status: grpcSucceeded(body) ? "succeeded" : "failed" } as const;
    } finally {
      body.fill(0);
    }
  } finally {
    frame.fill(0);
  }
}
