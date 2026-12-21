import { Notification, type BrowserWindow } from "electron";
import { notificationMessages } from "../../core/notifications/command.js";

// Keep the originating window and chat with each alert, including while
// a Windows toast is in Notification Center after its banner times out.
const alerts = new Map<string, Notification>();

export function dismissAlert(key: string) {
  const alert = alerts.get(key);
  alerts.delete(key);
  try {
    alert?.close();
  } catch {
    /* Native notifications are optional. */
  }
}

export function notifyChat(
  window: BrowserWindow | null,
  projectId: string,
  sessionId: string,
  event: keyof typeof notificationMessages,
  requestId?: string,
) {
  if (!window || window.isDestroyed() || window.isFocused()) return;
  const key = requestId ?? projectId + ":" + sessionId;
  try {
    if (!Notification.isSupported()) return;
    const alert = new Notification({
      title: "Hooman",
      body: notificationMessages[event],
    });
    alerts.set(key, alert);
    alert.once("failed", () => {
      if (alerts.get(key) === alert) alerts.delete(key);
    });
    alert.once("click", () => {
      if (alerts.get(key) !== alert || window.isDestroyed()) return;
      alerts.delete(key);
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      window.webContents.send("hooman:show-chat", {
        projectId,
        sessionId,
        requestId,
      });
    });
    alert.show();
  } catch {
    alerts.delete(key);
  }
}
