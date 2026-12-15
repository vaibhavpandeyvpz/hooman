import { AgentResultEvent, type Agent } from "@strands-agents/sdk";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { cachePath } from "../utils/paths.js";
import { buildNotifier } from "./build-notifier.js";
import { notificationCommand, type notificationMessages } from "./command.js";

type Attention = keyof typeof notificationMessages;
const senders = new WeakMap<object, (event: Attention) => Promise<void>>();
const run = promisify(execFile);
const icon = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".ts")
      ? "../../vscode/media/icon.png"
      : "./icon.png",
    import.meta.url,
  ),
);

// npm ships one package for all platforms. Build the branded sender on first
// use on macOS and publish it atomically across concurrent CLI processes.
async function ensureMacSender(app: string, dir: string) {
  if (existsSync(app)) return;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(dir, "build-"));
  try {
    const bundle = join(temp, "Hooman.app");
    await buildNotifier(bundle, icon);
    try {
      await rename(bundle, app);
    } catch (error) {
      if (!existsSync(app)) throw error;
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function deliver(event: Attention) {
  const dir = join(cachePath(), "notification-sender-v1");
  const app = join(dir, "Hooman.app");
  if (process.platform === "darwin") await ensureMacSender(app, dir);
  const cmd = notificationCommand(process.platform, event, { icon, app });
  if (cmd) await run(cmd[0], cmd[1], { windowsHide: true, timeout: 5000 });
}

export function enableDesktopNotifications(
  agent: Agent,
  enabled: () => boolean,
  send = deliver,
) {
  senders.set(agent, async (event) => {
    if (enabled()) {
      // An unavailable notification service must not change the agent result.
      try {
        await send(event);
      } catch (error) {
        console.debug("Desktop notification failed:", error);
      }
    }
  });
  agent.addHook(AgentResultEvent, async ({ result }) => {
    if (
      !agent.cancelSignal.aborted &&
      (result.stopReason === "endTurn" || result.stopReason === "stopSequence")
    )
      await notifyAttention(agent, "complete");
  });
}

export function notifyAttention(agent: object | undefined, event: Attention) {
  return agent && senders.get(agent)?.(event);
}
