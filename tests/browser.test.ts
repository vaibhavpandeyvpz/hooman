import { createServer } from "node:http";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { getModeTools } from "../src/core/modes/definitions.js";
import { createBrowserTool } from "../src/core/tools/browser.js";

test("browser is restricted to Agent mode and rejects unsafe batch shapes", async () => {
  assert.ok(getModeTools("agent")?.includes("browser"));
  for (const mode of ["ask", "plan", "design"] as const)
    assert.ok(!getModeTools(mode)?.includes("browser"));
  const browser = createBrowserTool();
  for (const commands of [[], [[]], [["close", "--all"]], [["eval", "1"]]])
    await assert.rejects(browser.invoke({ session: "test", commands }));
  await assert.rejects(
    browser.invoke({ session: "../test", commands: [["close"]] }),
  );
});

test(
  "browser reuses refs, compacts snapshots and stops at the first failure",
  {
    skip:
      process.env.HOOMAN_BROWSER_TEST !== "1" &&
      "Requires Agent Browser and Chromium",
  },
  async (t) => {
    const browser = createBrowserTool();
    const session = "hooman-test-" + process.pid;
    const run = (commands: string[][]) => browser.invoke({ session, commands });
    t.after(async () => {
      await run([["close"]]);
    });
    const page =
      "data:text/html,<title>Test</title><button onclick='this.innerText=123'>OK</button>";
    const first = await run([
      ["open", page],
      ["snapshot", "-i"],
    ]);
    assert.match(first[1].snapshot, /OK.*ref=e1/);
    assert.ok(!("refs" in first[1]));
    assert.ok(!("lifecycle" in first[0]));
    const next = await run([
      ["click", "@e1"],
      ["snapshot", "-i"],
      ["get", "invalid"],
      ["get", "title"],
    ]);
    assert.match(next[1].snapshot, /123/);
    assert.equal(next.length, 3);
    assert.equal(next[2].index, 2);
    assert.ok(next[2].error);
  },
);

test(
  "browser adopts a CLI profile without restarting its page",
  {
    skip:
      process.env.HOOMAN_BROWSER_TEST !== "1" &&
      "Requires Agent Browser and Chromium",
  },
  async (t) => {
    const session = "hm-profile-test-" + process.pid;
    const profile = await mkdtemp(join(tmpdir(), "hm-profile-"));
    const launcher = fileURLToPath(
      import.meta.resolve("agent-browser/bin/agent-browser.js"),
    );
    const cli = (...args: string[]) =>
      execFileSync(
        process.execPath,
        [launcher, "--session", session, ...args],
        { encoding: "utf8", windowsHide: true },
      ).trim();
    const tool = createBrowserTool();
    const read = () =>
      tool.invoke({ session, reuse: true, commands: [["get", "title"]] });
    t.after(async () => {
      try {
        cli("close");
      } finally {
        await rm(profile, { recursive: true, force: true, maxRetries: 5 });
      }
    });
    await assert.rejects(read(), /No running browser/);
    cli(
      "--profile",
      profile,
      "--headed",
      "false",
      "open",
      "data:text/html,<title>Initial</title>",
    );
    cli("eval", "document.title='Unpersisted change'");
    const endpoint = cli("get", "cdp-url");
    assert.equal((await read())[0].title, "Unpersisted change");
    assert.equal(
      (await tool.invoke({ session, commands: [["get", "title"]] }))[0].title,
      "Unpersisted change",
    );
    assert.equal(cli("get", "cdp-url"), endpoint);
  },
);

test("profile launch rejects conflicting options, relative paths and mixed discovery batches", async () => {
  const tool = createBrowserTool();
  const session = "bad-profile";
  const commands = [["open", "about:blank"]];
  for (const extra of [
    { profile: "../user" },
    { profile: "Default", reuse: true },
    { profile: "Default", commands: [["profiles"]] },
    { commands: [["profiles"], ["open", "about:blank"]] },
  ]) {
    await assert.rejects(tool.invoke({ session, commands, ...extra }));
  }
});

test(
  "browser launches and reopens a dedicated persistent profile",
  {
    skip:
      process.env.HOOMAN_BROWSER_TEST !== "1" &&
      "Requires Agent Browser and Chromium",
  },
  async (t) => {
    const browser = createBrowserTool();
    const session = "hm-persist-" + process.pid;
    const profile = await mkdtemp(join(tmpdir(), "hm persistent "));
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<script>document.title=localStorage.seen||"fresh";localStorage.seen="returning"</script>',
      );
    });
    t.after(async () => {
      server.close();
      await browser
        .invoke({ session, reuse: true, commands: [["close"]] })
        .catch(() => {});
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const launch = () =>
      browser.invoke({
        session,
        profile,
        commands: [
          ["open", "http://127.0.0.1:" + addr.port],
          ["get", "title"],
        ],
      });
    const resume = (op: string[]) =>
      browser.invoke({ session, reuse: true, commands: [op] });
    assert.equal((await launch())[1].title, "fresh");
    await assert.rejects(launch(), /already active/);
    assert.equal((await resume(["get", "title"]))[0].title, "fresh");
    await resume(["close"]);
    assert.equal((await launch())[1].title, "returning");
  },
);
