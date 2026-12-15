import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alerterActivationArgs,
  alerterAlertArgs,
} from "../src/core/notifications/alerter.js";
import {
  macNotificationTarget,
  notificationActions,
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

test("Alerter opens the originating app only when the user clicks", () => {
  const app = "/Applications/Visual Studio Code - Insiders.app";
  assert.deepEqual(
    alerterActivationArgs(
      '{"activationType":"actionClicked","activationValue":"Show"}',
      app,
      "Show",
    ),
    ["-a", app],
  );
  assert.deepEqual(
    alerterActivationArgs(
      '{"activationType":"contentsClicked"}',
      "com.apple.Terminal",
      "Show",
    ),
    ["-b", "com.apple.Terminal"],
  );
  for (const activationType of ["timeout", "closed", "actionClicked"]) {
    assert.equal(
      alerterActivationArgs(JSON.stringify({ activationType }), app, "Show"),
      undefined,
    );
  }
  assert.equal(
    alerterActivationArgs(
      '{"activationType":"contentsClicked"}',
      "--name",
      "Show",
    ),
    undefined,
  );
});

test("Alerter uses the bundled icon and the matching action for each alert", () => {
  assert.deepEqual(notificationActions, {
    input: "Answer in Hooman",
    approval: "Review approval",
    complete: "Show",
  });
  for (const event of ["input", "approval", "complete"] as const) {
    const action = notificationActions[event];
    const args = alerterAlertArgs({
      message: notificationMessages[event],
      action,
      icon: assets.icon,
    });
    assert.equal(args[args.indexOf("--app-icon") + 1], assets.icon);
    assert.equal(args[args.indexOf("--actions") + 1], action);
    const click = (activationValue: string) =>
      JSON.stringify({ activationType: "actionClicked", activationValue });
    assert.deepEqual(
      alerterActivationArgs(click(action), "com.apple.Terminal", action),
      ["-b", "com.apple.Terminal"],
    );
    assert.equal(
      alerterActivationArgs(click("Approve"), "com.apple.Terminal", action),
      undefined,
    );
  }
});

test("macOS selects the VS Code app or the terminal's bundle ID", () => {
  const code = "/Applications/Visual Studio Code - Insiders.app";
  assert.equal(
    macNotificationTarget({
      HOOMAN_X_VSCODE_NOTIFICATION_APP: code,
      TERM_PROGRAM: "Apple_Terminal",
    }),
    code,
  );
  assert.equal(
    macNotificationTarget({ __CFBundleIdentifier: "com.example.Terminal" }),
    "com.example.Terminal",
  );
  assert.equal(
    macNotificationTarget({ TERM_PROGRAM: "iTerm.app" }),
    "com.googlecode.iterm2",
  );
  assert.equal(macNotificationTarget({ TERM_PROGRAM: "unknown" }), undefined);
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
