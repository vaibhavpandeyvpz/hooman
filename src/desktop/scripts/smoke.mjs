import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright";

// Exercise the real app and both CLI children, without using a user's config or a real model.
const root = await mkdtemp(path.join(tmpdir(), "hooman desktop "));
const profile = path.join(root, "profile");
const cwd = path.join(root, "project");
const home = path.join(root, ".hooman");
await mkdir(profile);
await mkdir(cwd);
await writeFile(
  path.join(profile, "last-project.json"),
  JSON.stringify({ cwd }),
);
const model = "desktop-smoke";
let release;
const gate = new Promise((resolve) => {
  release = resolve;
});
const server = createServer(async (req, res) => {
  req.resume();
  if (req.url === "/api/tags")
    return res.end(JSON.stringify({ models: [{ name: model, model }] }));
  if (req.url === "/api/chat") {
    await gate;
    res.setHeader("Content-Type", "application/x-ndjson");
    for (const [content, done, thinking] of [
      ["", false, "Test provider summary"],
      ["Smoke ", false],
      ["passed", false],
      ["", true],
    ])
      res.write(
        JSON.stringify({
          model,
          created_at: new Date().toISOString(),
          message: { role: "assistant", content, thinking },
          done,
          ...(done
            ? { done_reason: "stop", prompt_eval_count: 8, eval_count: 2 }
            : {}),
        }) + "\n",
      );
    return res.end();
  }
  res.end("{}");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const endpoint = "http://127.0.0.1:" + server.address().port;
const executablePath = process.argv[2] || (await import("electron")).default;
const args = [
  "--user-data-dir=" + profile,
  ...(process.argv[2] ? [] : [path.resolve(import.meta.dirname, "..")]),
];
try {
  for (const firstRun of [true, false]) {
    const app = await electron.launch({
      executablePath,
      args,
      env: {
        ...process.env,
        HOOMAN_HOME: home,
        HOOMAN_DESKTOP_NODE: process.execPath,
      },
      timeout: 60000,
    });
    const page = await app.firstWindow();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(120000);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.emulateMedia({ colorScheme: firstRun ? "light" : "dark" });
    const shot = async (name) => {
      if (process.env.HOOMAN_SCREENSHOTS)
        await page.screenshot({
          animations: "disabled",
          path: path.join(process.env.HOOMAN_SCREENSHOTS, name + ".png"),
        });
    };
    try {
      if (firstRun) {
        await page.getByRole("radio", { name: "Ollama" }).click();
        await shot("onboarding");
        await page.getByPlaceholder("http://127.0.0.1:11434").fill(endpoint);
        await page.getByRole("button", { name: "Continue" }).click();
        await page.getByRole("button", { name: "Skip web search" }).click();
      }
      const composer = page.getByPlaceholder("Ask Hooman…");
      await composer.waitFor();
      await shot(firstRun ? "chat" : "replay");
      assert.ok((await page.getByTitle(cwd, { exact: true }).count()) > 0);
      if (firstRun) {
        const shortcut = (key) =>
          page.keyboard.press(
            (process.platform === "darwin" ? "Meta+" : "Control+") + key,
          );
        // Switching from a blank chat must delete the old session and its tab,
        // even if changing modes created a snapshot before the first prompt.
        await composer.fill("/mode ask");
        await composer.press("Enter");
        await page
          .locator("main button")
          .filter({ hasText: /^Ask$/ })
          .waitFor();
        await shortcut("i");
        const oldId = await page.locator(".inspector dd").last().innerText();
        await page.keyboard.press("Escape");
        await shortcut("n");
        await page
          .locator("main button")
          .filter({ hasText: /^Agent$/ })
          .waitFor();
        const tabs = page.locator(".chat-header button[aria-pressed]");
        assert.equal(await tabs.count(), 1);
        const files = await readdir(home, { recursive: true });
        const index = files.find((file) => file.endsWith("sessions.jsonl"));
        assert.ok(index);
        const records = (await readFile(path.join(home, index), "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        assert.ok(
          records.some((entry) => entry.sessionId === oldId && entry.deleted),
        );
        assert.ok(!files.some((file) => file.includes(oldId)));
        await page.locator(".recent").first().waitFor();
        assert.equal(await page.locator(".recent").count(), 1);
        await click("Explore project");
        assert.match(await composer.inputValue(), /structure of this project/);
        assert.ok(
          await composer.evaluate((el) => el === document.activeElement),
        );
        await shortcut("n");
        await tabs.nth(1).waitFor();
        await shortcut("1");
        await tabs.nth(1).waitFor({ state: "detached" });
        assert.match(await composer.inputValue(), /structure of this project/);
        await shortcut("k");
        const search = page.getByRole("combobox", {
          name: "Search chats, projects and commands",
        });
        await search.fill("dark theme");
        await search.press("Enter");
        await page.locator("body.vscode-dark").waitFor();
        await composer.fill("");
        await shot("dark-home");
        await shortcut("k");
        await search.fill("unmatched command xyz");
        await page
          .getByText("No matching chats, projects or commands")
          .waitFor();
        await search.fill("theme");
        await search.press("ArrowDown");
        assert.equal(
          await search.getAttribute("aria-activedescendant"),
          "match-1",
        );
        await search.press("Escape");
        await search.waitFor({ state: "hidden" });
        await shortcut("k");
        await shot("search");
        await page.keyboard.press("Escape");
        await click("System theme");
        await shortcut("/");
        await page
          .getByRole("dialog", { name: "Keyboard shortcuts" })
          .waitFor();
        await page.keyboard.press("Escape");
        const resize = page.getByRole("separator", { name: "Resize sidebar" });
        await resize.press("ArrowRight");
        assert.equal(await resize.getAttribute("aria-valuenow"), "262");
        await resize.press("ArrowLeft");
        await shortcut("l");
        assert.ok(
          await composer.evaluate((el) => el === document.activeElement),
        );
        await composer.fill("/init");
        await page.getByTitle("init", { exact: true }).waitFor();
        await composer.fill("/mode ask");
        await composer.press("Enter");
        await page
          .locator("main button")
          .filter({ hasText: /^Ask$/ })
          .waitFor();
        await composer.fill("/status");
        await composer.press("Enter");
        await page.getByText("Session details", { exact: true }).waitFor();
        await page.keyboard.press("Escape");
        await composer.fill("Describe the smoke test");
        await composer.press("Enter");
        const queue = page.getByPlaceholder("Queue a follow-up…");
        await queue.fill("Check the next step");
        await queue.press("Enter");
        await page.getByTitle("Check the next step").waitFor();
        await shot("queue");
        await page.getByTitle("Edit", { exact: true }).click();
        assert.equal(await queue.inputValue(), "Check the next step");
        await queue.fill("");
        release();
      }
      await page
        .locator("main .scroll-thin.flex-1")
        .getByText("Smoke passed", { exact: true })
        .last()
        .waitFor();
      await composer.waitFor();
      const thought = page.getByRole("button", { name: /Thought for/ }).first();
      await thought.waitFor({ timeout: 12000 });
      await thought.click();
      await page
        .getByText("Test provider summary", { exact: true })
        .first()
        .waitFor({ timeout: 12000 });
      await shot(firstRun ? "answer" : "dark");
      assert.equal(
        await page
          .locator("main")
          .getByText("Describe the smoke test", { exact: true })
          .count(),
        1,
      );
      if (firstRun) {
        await page.keyboard.press("Control+f");
        const find = page.getByRole("searchbox", { name: "Find in chat" });
        await find.fill("smoke");
        await page
          .getByText("1 of 2", { exact: true })
          .waitFor({ timeout: 5000 });
        await find.press("Enter");
        await page
          .getByText("2 of 2", { exact: true })
          .waitFor({ timeout: 5000 });
        await find.press("Escape");
        await page.keyboard.press("Control+i");
        await page.getByText("Session details", { exact: true }).waitFor();
        await shot("details");
        await click("Changes");
        await page.getByText("No pending changes").waitFor();
        await click("Tools");
        await page.getByText("No tool calls yet").waitFor();
        await click("Jobs");
        await page.getByText("No running jobs").waitFor();
        await page.keyboard.press("Escape");
        await page.getByTitle("Fork active chat").click();
        await page
          .locator('main button[aria-pressed="true"]')
          .filter({ hasText: "(fork)" })
          .waitFor();
        await page.getByPlaceholder("Ask Hooman…").waitFor();
        await page
          .locator("main")
          .getByText("Describe the smoke test", { exact: true })
          .waitFor();
        await click("History");
        await page.getByLabel("Search sessions").fill("(fork)");
        await page.getByTitle("Session actions", { exact: true }).click();
        await page.getByRole("menuitem", { name: "Rename" }).click();
        await page.getByLabel("Session title").fill("Second conversation");
        await page.getByLabel("Session title").press("Enter");
        await page.locator("aside").getByText("Second conversation").waitFor();
        await page.getByTitle("Close (Esc)").click();
        await shot("fork");
        await page.keyboard.press("Control+Tab");
        await page
          .locator('.chat-header [aria-pressed="true"]')
          .filter({ hasText: "Smoke passed" })
          .waitFor();
        await page.keyboard.press("Control+2");
        await page
          .locator('.chat-header [aria-pressed="true"]')
          .filter({ hasText: "Second conversation" })
          .waitFor();
      }
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("button", { name: "Models", exact: true }).click();
      await page.getByText("Providers", { exact: true }).first().waitFor();
      await shot("settings");
      await page
        .getByText(/ollama/i)
        .filter({ visible: true })
        .first()
        .waitFor();
      await click("Voice");
      await shot("voice");
      await click("Project");
      await page
        .getByTitle(path.join(cwd, ".hooman", "config.json"), { exact: true })
        .waitFor();
      await click("Global");
      await page
        .getByTitle(path.join(home, "config.json"), { exact: true })
        .waitFor();
      await click("MCP servers");
      await page.getByText("Hooman MCP", { exact: true }).waitFor();
      await page.getByText("No servers yet.", { exact: false }).waitFor();
      await click("Skills");
      await page.getByText("Hooman skills", { exact: true }).waitFor();
      await click("Back to chat");
      await page.getByTitle(/Toggle sidebar/).click();
      await page.setViewportSize({ width: 760, height: 560 });
      const folder = page.getByRole("button", { name: "Switch project" });
      assert.equal(await folder.locator("svg").count(), 1);
      const offset = await folder.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const icon = button.querySelector("svg").getBoundingClientRect();
        return Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2);
      });
      assert.ok(offset < 1, "Collapsed project icon should be centered");
      await shot("compact");
      await page.keyboard.press("Control+i");
      await page.locator(".inspector").waitFor();
      await shot("compact-inspector");
      assert.equal(await composer.isVisible(), false);
      await page.keyboard.press("Control+l");
      await composer.waitFor();
      await page.keyboard.press("Control+k");
      const quick = page.getByRole("combobox", {
        name: "Search chats, projects and commands",
      });
      await quick.fill("Second conversation");
      await quick.press("Enter");
      await quick.waitFor({ state: "hidden" });
      await folder.click();
      await page.getByRole("button", { name: "Open folder…" }).waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await folder.getAttribute("aria-expanded"), "false");

      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.keyboard.press("Control+b");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await composer.waitFor();
      assert.deepEqual(errors, []);
      assert.equal(await page.locator('[role="alert"]').count(), 0);
      console.log(
        firstRun
          ? "Setup, commands, chat, queue, fork, rename and settings passed"
          : "Restart and session replay passed",
      );
    } catch (error) {
      await shot("failure");
      console.error(errors, await page.locator("body").innerText());
      throw error;
    } finally {
      await app.close();
    }
  }
} finally {
  release();
  server.close();
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}
