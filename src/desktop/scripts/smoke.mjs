import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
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
      await page.getByTitle("Toggle sidebar (Ctrl+B)").click();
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
