import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { BrowserWindow } from "electron";

// Design artifacts run in their own temporary Chromium session, without
// the Hooman preload, cookies, native permissions or access to Node.
const previews = new Map<string, BrowserWindow>();

export function closePreview(key: string) {
  previews.get(key)?.destroy();
}

export async function showPreview(
  parent: BrowserWindow,
  key: string,
  raw: string,
) {
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password
  )
    return;
  closePreview(key);
  const preview = new BrowserWindow({
    parent,
    icon: join(import.meta.dirname, "icon.png"),
    title: "Design preview",
    autoHideMenuBar: true,
    width: 1080,
    height: 760,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: "design-" + randomUUID(),
    },
  });
  previews.set(key, preview);
  preview.once("closed", () => {
    if (previews.get(key) === preview) previews.delete(key);
  });
  const contents = preview.webContents;
  contents.session.setPermissionRequestHandler(
    (_contents, _permission, respond) => respond(false),
  );
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.on("will-download", (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const restrictNavigation = (event: {
    url: string;
    preventDefault(): void;
  }) => {
    if (URL.parse(event.url)?.origin !== url.origin) event.preventDefault();
  };
  contents.on("will-navigate", restrictNavigation);
  contents.on("will-redirect", restrictNavigation);
  try {
    await preview.loadURL(url.href);
    if (!preview.isDestroyed()) preview.show();
  } catch (error) {
    if (preview.isDestroyed()) return;
    preview.destroy();
    throw error;
  }
}
