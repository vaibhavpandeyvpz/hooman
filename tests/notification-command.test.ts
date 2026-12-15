import assert from "node:assert/strict";
import { test } from "node:test";
import {
  notificationCommand,
  notificationMessages,
} from "../src/core/notifications/command.js";

const assets = {
  icon: "/test dir/media/icon.png",
  app: "/test dir/out/Hooman.app",
};

for (const platform of ["darwin", "win32", "linux"] as const) {
  test(`${platform} alerts distinguish questions, approvals and finished turns`, () => {
    for (const event of ["input", "approval", "complete"] as const) {
      const command = notificationCommand(platform, event, assets);
      assert.ok(command);
      assert.ok(
        command[1].some((arg) => arg.includes(notificationMessages[event])),
      );
    }
  });
}

test("macOS launches the bundled Hooman sender without activating it", () => {
  assert.deepEqual(notificationCommand("darwin", "input", assets), [
    "/usr/bin/open",
    [
      "-g",
      "-n",
      "-a",
      "/test dir/out/Hooman.app",
      "--args",
      notificationMessages.input,
    ],
  ]);
});

test("Linux passes the installed icon as one argument", () => {
  assert.ok(
    notificationCommand("linux", "input", assets)?.[1].includes(
      "/test dir/media/icon.png",
    ),
  );
});

test("Windows uses a logo override safe for both XML and PowerShell", () => {
  const script = notificationCommand("win32", "input", {
    ...assets,
    icon: "C:\\O'Brien & Co\\media\\icon.png",
  })?.[1].at(-1);
  assert.ok(
    script?.includes(
      'placement="appLogoOverride" src="file:///C:/O%27Brien%20%26%20Co/media/icon.png"',
    ),
  );
});

test("unsupported platforms leave notification delivery to VS Code", () => {
  assert.equal(notificationCommand("aix", "input", assets), undefined);
});
