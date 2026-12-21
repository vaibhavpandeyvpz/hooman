import { AgentResultEvent, type Agent } from "@strands-agents/sdk";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cachePath } from "../utils/paths.js";
import type { notificationMessages } from "./command.js";

type Attention = keyof typeof notificationMessages;
const senders = new WeakMap<object, (event: Attention) => Promise<void>>();
function deliver(event: Attention) {
  if (!["darwin", "linux", "win32"].includes(process.platform)) return;
  const source = import.meta.url.endsWith(".ts");
  const worker = fileURLToPath(
    new URL(source ? "./worker.ts" : "./worker.js", import.meta.url),
  );
  const loader = source ? ["--import", import.meta.resolve("tsx")] : [];
  // A toast can be clicked after `exec` has exited. Never inherit its stdio.
  const child = spawn(
    process.execPath,
    [...loader, worker, event, resolve(cachePath())],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    },
  );
  child.on("error", (error) =>
    console.debug("Could not start desktop notification:", error),
  );
  child.unref();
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
