import { win32 } from "node:path";
import { pathToFileURL } from "node:url";

export const notificationMessages = {
  input: "Hooman is waiting for your input.",
  approval: "Hooman needs your approval.",
  complete: "Hooman has finished your turn.",
} as const;

export const notificationActions = {
  input: "Answer in Hooman",
  approval: "Review approval",
  complete: "Show",
} as const;

export function macNotificationTarget(env: NodeJS.ProcessEnv) {
  if (env.HOOMAN_X_VSCODE_NOTIFICATION_APP)
    return env.HOOMAN_X_VSCODE_NOTIFICATION_APP;
  if (env.__CFBundleIdentifier) return env.__CFBundleIdentifier;
  switch (env.TERM_PROGRAM) {
    case "Apple_Terminal":
      return "com.apple.Terminal";
    case "iTerm.app":
      return "com.googlecode.iterm2";
    case "vscode":
      return "com.microsoft.VSCode";
    case "WarpTerminal":
      return "dev.warp.Warp-Stable";
    default:
      return undefined;
  }
}

export function notificationCommand(
  platform: NodeJS.Platform,
  event: keyof typeof notificationMessages,
  assets: { icon: string; app: string },
): [string, string[]] | undefined {
  const message = notificationMessages[event];
  switch (platform) {
    case "darwin":
      return [
        "/usr/bin/open",
        ["-g", "-n", "-a", assets.app, "--args", message],
      ];
    case "linux":
      return [
        "notify-send",
        ["--app-name=Hooman", "--icon", assets.icon, "Hooman", message],
      ];
    case "win32": {
      const icon = pathToFileURL(assets.icon, { windows: true })
        .href.replaceAll("&", "%26")
        .replaceAll("'", "%27");
      return [
        win32.join(
          process.env.SystemRoot ?? "C:\\Windows",
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe",
        ),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `
        $ErrorActionPreference = 'Stop'
        $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
        $xml = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime]::new()
        $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>Hooman</text><text>${message}</text><image placement="appLogoOverride" src="${icon}"/></binding></visual></toast>')
        $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Microsoft.Windows.PowerShell').Show($toast)
      `,
        ],
      ];
    }
    default:
      return undefined;
  }
}
