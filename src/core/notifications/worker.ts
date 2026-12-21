import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { notifyWithAlerter } from "./alerter.js";
import { buildNotifier } from "./build-notifier.js";
import {
  macNotificationTarget,
  notificationActions,
  notificationCommand,
  notificationMessages,
} from "./command.js";

type Attention = keyof typeof notificationMessages;
type Notifier = {
  notify(
    options: {
      title: string;
      message: string;
      icon?: string;
      "app-name"?: string;
    },
    callback: (error?: Error | null) => void,
  ): void;
};
const run = promisify(execFile);
const icon = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".ts")
      ? "../../vscode/media/icon.png"
      : "./icon.png",
    import.meta.url,
  ),
);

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

async function notify(event: Attention, cache: string) {
  const platform = process.platform;
  const message = notificationMessages[event];
  const target =
    platform === "darwin" ? macNotificationTarget(process.env) : undefined;
  if (target && Number.parseInt(release(), 10) >= 22) {
    try {
      await notifyWithAlerter(
        cache,
        { message, action: notificationActions[event], icon },
        target,
      );
      return;
    } catch {
      // The verified helper wasn't available; use the regular notifier.
    }
  }
  try {
    // Optional: node-notifier 12 requires a newer Node patch than Hooman does.
    const moduleName = "node-notifier";
    const { default: notifier } = (await import(moduleName)) as {
      default: Notifier;
    };
    await new Promise<void>((resolve, reject) => {
      notifier.notify(
        {
          title: "Hooman",
          message,
          ...(platform === "darwin" ? {} : { icon }),
          ...(platform === "linux" ? { "app-name": "Hooman" } : {}),
        },
        (error) => (error ? reject(error) : resolve()),
      );
    });
    return;
  } catch {
    // Native informational alert when the package is absent or its helper fails.
  }
  const dir = join(cache, "notification-sender-v1");
  const app = join(dir, "Hooman.app");
  if (platform === "darwin") await ensureMacSender(app, dir);
  const cmd = notificationCommand(platform, event, { icon, app });
  if (cmd) await run(cmd[0], cmd[1], { windowsHide: true, timeout: 5000 });
}

const [, , event, cache] = process.argv;
if (event && cache && Object.hasOwn(notificationMessages, event)) {
  // Limit the lifetime even if a platform notifier never calls back.
  const watchdog = setTimeout(() => process.exit(1), 150_000);
  await notify(event as Attention, cache).catch(() => {});
  clearTimeout(watchdog);
}
