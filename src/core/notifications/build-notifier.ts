import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

// Notification Center takes its sender identity and icon from the app bundle.
export async function buildNotifier(app: string, icon: string) {
  const resources = `${app}/Contents/Resources`;
  const plist = `${app}/Contents/Info.plist`;
  await run("/usr/bin/osacompile", [
    "-l",
    "JavaScript",
    "-o",
    app,
    "-e",
    `
    ObjC.import('Foundation');
    function run() {
      if ($.NSProcessInfo.processInfo.arguments.count < 2) return;
      const app = Application.currentApplication();
      app.includeStandardAdditions = true;
      app.displayNotification($.NSProcessInfo.processInfo.arguments.lastObject.js, {withTitle: 'Hooman'});
    }
  `,
  ]);
  await run("/usr/bin/sips", [
    "-s",
    "format",
    "icns",
    icon,
    "--out",
    `${resources}/applet.icns`,
  ]);
  await rm(`${resources}/Assets.car`, { force: true });
  await run("/usr/bin/plutil", [
    "-replace",
    "CFBundleIdentifier",
    "-string",
    "com.vpz.hooman.notifications",
    plist,
  ]);
  await run("/usr/bin/plutil", [
    "-replace",
    "LSUIElement",
    "-bool",
    "true",
    plist,
  ]);
  await run("/usr/bin/codesign", ["--force", "--sign", "-", app]);
}
