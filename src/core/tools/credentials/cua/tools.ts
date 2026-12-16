import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectCua, sendCuaKeystrokes } from "./client.js";

export async function typeCuaCredential(
  value: Buffer,
  cwd: string,
  signal: AbortSignal,
) {
  const home = process.env.CUA_HOME || join(homedir(), ".cua");
  let target: string;
  try {
    const state = JSON.parse(
      await readFile(join(home, "do_target.json"), {
        encoding: "utf8",
        signal,
      }),
    );
    if (!state?.provider || typeof state.name !== "string" || !state.name) {
      return { status: "cua_target_not_selected" } as const;
    }
    if (state.provider === "host") await access(join(home, "host_consented"));
    target = state.name;
  } catch {
    signal.throwIfAborted();
    return { status: "cua_unavailable" } as const;
  }
  const connection = await connectCua(target, cwd, signal);
  return connection
    ? sendCuaKeystrokes(connection, value, signal)
    : ({ status: "cua_unavailable" } as const);
}
