import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readdir,
  realpath,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron as electron } from "playwright";

// Exercise the real app and both CLI children, without using a user's config or a real model.
const root = await realpath(
  await mkdtemp(path.join(tmpdir(), "hooman desktop ")),
);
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
let nextTool;
const assignment = "Inspect workspace fixtures";
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (req.url === "/api/tags")
    return res.end(JSON.stringify({ models: [{ name: model, model }] }));
  if (req.url === "/api/chat") {
    await gate;
    res.setHeader("Content-Type", "application/x-ndjson");
    if (body.includes("Predict what the user is most likely")) {
      const content = JSON.stringify({
        suggestion: body.includes("Test the prompt suggestion")
          ? "Add a regression test"
          : null,
      });
      res.write(
        JSON.stringify({
          model,
          message: { role: "assistant", content },
          done: false,
        }) + "\n",
      );
      return res.end(
        JSON.stringify({
          model,
          message: { role: "assistant", content: "" },
          done: true,
          done_reason: "stop",
        }) + "\n",
      );
    }
    // Keep just the specialist streaming until the Stop request cancels it.
    if (
      JSON.parse(body).messages.some(
        (message) =>
          message.role === "user" &&
          JSON.stringify(message.content).includes(assignment),
      )
    ) {
      res.write(
        JSON.stringify({
          model,
          message: { role: "assistant", content: "Reviewing **fixtures**" },
          done: false,
        }) + "\n",
      );
      return;
    }
    if (nextTool) {
      const pending = nextTool;
      nextTool = undefined;
      const tool = await pending;
      const message = {
        role: "assistant",
        content: "",
        tool_calls: [{ function: tool }],
      };
      res.write(JSON.stringify({ model, message, done: false }) + "\n");
      return res.end(
        JSON.stringify({
          model,
          message: { role: "assistant", content: "" },
          done: true,
          done_reason: "stop",
        }) + "\n",
      );
    }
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
    // Exercise Electron's click handler without displaying system alerts in CI.
    await app.evaluate(
      ({ Notification, dialog }, { cwd, acceptTrust }) => {
        globalThis.trustPrompts = [];
        const show = dialog.showMessageBox;
        dialog.showMessageBox = async (...args) => {
          const options = args.at(-1);
          if (options.message !== "Trust this project?") return show(...args);
          globalThis.trustPrompts.push(options);
          return {
            response:
              acceptTrust && options.detail.startsWith(cwd + "\n") ? 1 : 0,
          };
        };
        globalThis.alerts = [];
        Notification.isSupported = () => true;
        Notification.prototype.show = function () {
          globalThis.alerts.push(this);
        };
      },
      { cwd, acceptTrust: !firstRun },
    );
    const clickAlert = async (expected) => {
      const deadline = Date.now() + 15000;
      while (
        Date.now() < deadline &&
        !(await app.evaluate(() => globalThis.alerts.length))
      ) {
        await page.waitForTimeout(100);
      }
      assert.deepEqual(
        await app.evaluate(() => globalThis.alerts.map((n) => n.body)),
        [expected],
      );
      await app.evaluate(() => {
        globalThis.alerts.shift().emit("click");
      });
      assert.ok(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isVisible(),
        ),
      );
    };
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
        // The tab closes immediately. IPC deletes the index entry and then
        // removes its snapshot, which can finish after the next chat renders.
        const deadline = Date.now() + 5000;
        let files = await readdir(home, { recursive: true });
        while (
          files.some((file) => file.includes(oldId)) &&
          Date.now() < deadline
        ) {
          await delay(50);
          files = await readdir(home, { recursive: true });
        }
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
        await page.getByRole("button", { name: /^Explore project/ }).click();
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
        // Stub only the operating system picker, using real paths inside the
        // temporary project. Desktop keeps native drops path-backed.
        const sample = path.join(cwd, "sample #1.txt");
        await writeFile(sample, "attachment");
        await app.evaluate(
          ({ dialog }, { cwd, sample }) => {
            const original = dialog.showOpenDialog;
            let count = 0;
            dialog.showOpenDialog = async (_window, options) => {
              if (++count === 2) dialog.showOpenDialog = original;
              return {
                canceled: false,
                filePaths: [
                  options.properties.includes("openDirectory") ? cwd : sample,
                ],
              };
            };
          },
          { cwd, sample },
        );
        for (const [label, file] of [
          ["Attach files", sample],
          ["Attach folders", cwd],
        ]) {
          await click(label);
          await page
            .getByTitle("Open " + file, { exact: true })
            .waitFor({ timeout: 5000 });
          await click("Remove attachment");
        }
        await page.evaluate(() => {
          const field = document.createElement("input");
          field.type = "file";
          document.body.append(field);
        });
        await page.locator("body > input[type=file]").setInputFiles(sample);
        await page.evaluate(() => {
          const field = document.querySelector("body > input[type=file]");
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(field.files[0]);
          document
            .querySelector(".composer-box")
            .dispatchEvent(
              new DragEvent("drop", { bubbles: true, dataTransfer }),
            );
          field.remove();
        });
        await page
          .getByTitle("Open " + sample, { exact: true })
          .waitFor({ timeout: 5000 });
        await click("Remove attachment");
        await click("Browse commands (/)");
        await page
          .getByRole("listbox", { name: "Slash commands" })
          .waitFor({ timeout: 5000 });
        await composer.press("ArrowDown");
        assert.equal(
          await composer.getAttribute("aria-activedescendant"),
          "slash-1",
        );
        await composer.press("Escape");
        assert.equal(await composer.inputValue(), "");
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
        await shortcut("n");
        await tabs.nth(1).waitFor();
        await composer.waitFor();
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].hide(),
        );
        release();
        await clickAlert("Hooman has finished your turn.");
        await tabs.nth(1).waitFor({ state: "detached", timeout: 5000 });
        console.log("Background completion restored the originating chat");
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
        await page.getByLabel("Session title").fill("A friendly greeting");
        await page.getByLabel("Session title").press("Enter");
        await page.locator("aside").getByText("A friendly greeting").waitFor();
        await page.getByTitle("Close (Esc)").click();
        // Truncation must leave room for descenders in both tab states.
        const titles = page.locator(
          ".chat-header button[aria-pressed] > .truncate",
        );
        assert.equal(await titles.count(), 2);
        await titles.evaluateAll((labels) => {
          for (const label of labels) {
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            const box = label.getBoundingClientRect();
            if (text.top < box.top - 1 || text.bottom > box.bottom + 1)
              throw Error("Tab clips its title: " + label.textContent);
          }
        });
        await shot("fork");
        await page.keyboard.press("Control+Tab");
        await page
          .locator('.chat-header [aria-pressed="true"]')
          .filter({ hasText: "Smoke passed" })
          .waitFor();
        await page.keyboard.press("Control+2");
        await page
          .locator('.chat-header [aria-pressed="true"]')
          .filter({ hasText: "A friendly greeting" })
          .waitFor();
      }
      if (!firstRun) {
        // Feed the renderer representative ACP events without running a shell command.
        await page.keyboard.press("Control+i");
        const sessionId = await page
          .locator(".inspector dd")
          .last()
          .innerText();
        await page.keyboard.press("Escape");
        const snippet = "const labels = projects.map(project => project.name);";
        await page.evaluate(
          ({ sessionId, snippet }) => {
            Object.defineProperty(navigator, "clipboard", {
              value: {
                writeText: async (text) => {
                  window.copied = text;
                },
              },
            });
            const send = (update) =>
              window.dispatchEvent(
                new MessageEvent("message", {
                  data: { type: "update", sessionId, update },
                }),
              );
            send({
              sessionUpdate: "user_message_chunk",
              messageId: "prompt-2",
              content: { type: "text", text: "How do I list project names?" },
            });
            send({
              sessionUpdate: "tool_call",
              toolCallId: "shell-1",
              title: "shell",
              kind: "execute",
              status: "completed",
              rawInput: { command: "npm run typecheck" },
              content: [
                {
                  type: "content",
                  content: { type: "text", text: "x".repeat(4050) + "Done" },
                },
              ],
            });
            send({
              sessionUpdate: "agent_message_chunk",
              messageId: "answer-2",
              content: {
                type: "text",
                text:
                  "Use `map` to get the names in project order.\n\n```ts\n" +
                  snippet +
                  "\n```",
              },
            });
          },
          { sessionId, snippet },
        );
        const code = page.locator(".code-block pre");
        await code.waitFor({ timeout: 5000 });
        assert.equal(await code.innerText(), snippet);
        assert.equal(
          await page.locator(".markdown-body p code").last().innerText(),
          "map",
        );
        await click("Wrap lines");
        assert.equal(
          await code.evaluate((el) => getComputedStyle(el).whiteSpace),
          "pre-wrap",
        );
        await click("Copy code");
        await page.waitForFunction((text) => window.copied === text, snippet, {
          timeout: 5000,
        });
        await shot("code");
        const tool = page.getByTitle("npm run typecheck");
        await tool.click();
        await click("Show all");
        await page
          .locator(".tool-card pre")
          .filter({ hasText: "Done" })
          .waitFor({ timeout: 5000 });
        await click("Copy output");
        await page.waitForFunction(
          () => window.copied.endsWith("Done"),
          undefined,
          { timeout: 5000 },
        );
        await tool.click();
        await composer.fill("Existing draft");
        await page.getByTitle("Add prompt text to composer").last().click();
        assert.equal(
          await composer.inputValue(),
          "Existing draft\n\nHow do I list project names?",
        );
        await composer.fill("");
        await page.setViewportSize({ width: 900, height: 540 });
        await page.getByTitle("Jump to prompt").click();
        const filter = page.getByRole("searchbox", { name: "Filter prompts" });
        await shot("outline");
        await filter.fill("Describe");
        await filter.press("Enter");
        assert.ok(
          await page
            .locator(".user-turn")
            .first()
            .evaluate((el) => el === document.activeElement),
        );
        await page
          .getByTitle("Jump to latest message")
          .click({ timeout: 5000 });
        await page.waitForFunction(
          () => {
            const feed = document.querySelector(".chat-transcript");
            return feed.scrollHeight - feed.clientHeight - feed.scrollTop < 2;
          },
          undefined,
          { timeout: 5000 },
        );
        await page.evaluate(async (sessionId) => {
          const feed = document.querySelector(".chat-transcript");
          const settled = () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
            );
          const dispatch = async (data) => {
            window.dispatchEvent(
              new MessageEvent("message", { data: { sessionId, ...data } }),
            );
            await settled();
          };
          const checkBottom = (event) => {
            const outer = document.scrollingElement;
            if (outer.scrollHeight > outer.clientHeight || window.scrollY !== 0)
              throw Error("Transcript extended the outer page after " + event);
            if (feed.scrollHeight - feed.clientHeight - feed.scrollTop > 2)
              throw Error(
                "Did not follow " +
                  event +
                  " " +
                  [
                    feed.scrollTop,
                    feed.scrollHeight,
                    feed.clientHeight,
                    window.scrollY,
                  ],
              );
          };
          const scrollUp = async () => {
            feed.scrollTop = 0;
            await settled();
            if (feed.scrollHeight <= feed.clientHeight || feed.scrollTop > 1)
              throw Error("Cannot scroll through history");
          };
          const chunk = {
            type: "update",
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: "answer-2",
              content: {
                type: "text",
                text: "\n\n" + "Streaming a longer reply.\n".repeat(24),
              },
            },
          };
          if (window.scrollY !== 0) throw Error("Jump moved outer page");
          const streaming = dispatch(chunk);
          // The jump's queued scroll event can arrive after the next chunk
          // changes the layout but before ResizeObserver runs.
          feed.dispatchEvent(new Event("scroll"));
          await streaming;
          checkBottom("streaming content");
          await scrollUp();
          await dispatch(chunk);
          await dispatch({ type: "promptEnd", sessionId: "background" });
          if (feed.scrollTop > 1)
            throw Error(
              "Lost manual scroll position during streaming or a background turn",
            );
          await dispatch({ type: "promptStart" });
          checkBottom("a new prompt");
          await scrollUp();
          await dispatch({
            type: "permission",
            question: true,
            requestId: "pending",
            title: "Choose a file",
            options: [{ name: "Skip", optionId: "skip", kind: "reject_once" }],
          });
          checkBottom("a question");
          await dispatch({ type: "permissionResolved", requestId: "pending" });
          await scrollUp();
          await dispatch({ type: "promptEnd" });
          checkBottom("turn completion");
        }, sessionId);
        const feed = page.locator(".chat-transcript");
        const composerBefore = await composer.boundingBox();
        await feed.hover();
        await page.mouse.wheel(0, 1200);
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        assert.deepEqual(await composer.boundingBox(), composerBefore);
        console.log(
          "Transcript follows prompts, questions and turn endings while preserving manual scrollback",
        );
        await page.setViewportSize({ width: 1184, height: 761 });
      }
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      const modes = page.getByRole("group", { name: "Prompt suggestions" });
      await modes.waitFor({ timeout: 8000 });
      assert.ok(await modes.getByRole("radio", { name: "Simple" }).isChecked());
      if (firstRun) {
        for (const [label, value] of [
          ["Full prompt", "full"],
          ["Off", "off"],
          ["Simple", "simple"],
        ]) {
          await modes.getByText(label, { exact: true }).click();
          const until = Date.now() + 3500;
          while (Date.now() < until) {
            if (
              JSON.parse(await readFile(path.join(home, "config.json"), "utf8"))
                .suggestions === value
            )
              break;
            await delay(50);
          }
          assert.equal(
            JSON.parse(await readFile(path.join(home, "config.json"), "utf8"))
              .suggestions,
            value,
          );
          assert.ok(
            await modes.getByRole("radio", { name: label }).isChecked(),
          );
        }
      }
      await page.getByRole("button", { name: "Models", exact: true }).click();
      await page.getByText("Providers", { exact: true }).first().waitFor();
      await shot("settings");
      await page
        .getByText(/ollama/i)
        .filter({ visible: true })
        .first()
        .waitFor();
      const sections = page.getByRole("navigation", {
        name: "Configuration sections",
      });
      const tabs = page.getByRole("navigation", { name: "Model sections" });
      const voiceTab = tabs.getByRole("button", { name: "Voice", exact: true });
      assert.deepEqual(await tabs.getByRole("button").allTextContents(), [
        "Providers",
        "LLMs",
        "Decisions",
        "Transcription",
        "Voice",
      ]);
      await click("LLMs");
      const models = page
        .locator("section")
        .filter({ hasText: "Language models" });
      await models
        .getByRole("button", { name: /^Edit / })
        .first()
        .click();
      const advanced = page.getByText("Advanced options", { exact: true });
      const temperature = page.getByLabel("Temperature");
      assert.equal(await temperature.isVisible(), false);
      await advanced.click({ timeout: 5000 });
      await temperature.waitFor({ timeout: 5000 });
      await advanced.click();
      const judge = page.getByRole("switch", { name: "Use as goal judge" });
      assert.equal(await judge.isChecked(), !firstRun);
      await judge.press("Space");
      assert.equal(await judge.isChecked(), firstRun);
      await shot("goal-judge");
      await click("Save");
      await models.getByText(/Goal judge/).waitFor({
        state: firstRun ? "visible" : "hidden",
        timeout: 5000,
      });
      await models
        .getByText("Default", { exact: true })
        .waitFor({ timeout: 5000 });
      await click("Transcription");
      await page
        .getByRole("button", { name: /^Edit / })
        .first()
        .waitFor({ timeout: 5000 });
      await voiceTab.click();
      assert.equal(await voiceTab.getAttribute("aria-pressed"), "true");
      await page
        .getByRole("button", { name: "Edit Pocket TTS" })
        .click({ timeout: 5000 });
      await page
        .getByText("Edit voice model", { exact: true })
        .waitFor({ timeout: 5000 });
      if (process.env.HOOMAN_SCREENSHOTS)
        await page.getByRole("dialog").screenshot({
          path: path.join(process.env.HOOMAN_SCREENSHOTS, "speech-editor.png"),
        });
      const threads = page.getByLabel(/CPU threads/);
      assert.equal(await threads.isVisible(), false);
      await advanced.click({ timeout: 5000 });
      await threads.waitFor({ timeout: 5000 });
      if (process.env.HOOMAN_SCREENSHOTS)
        await page.getByRole("dialog").screenshot({
          path: path.join(
            process.env.HOOMAN_SCREENSHOTS,
            "speech-advanced.png",
          ),
        });
      await click("Cancel");
      if (firstRun) {
        await page.getByLabel("New model name").fill("Local voice");
        await click("Add model");
        const dialog = page.getByRole("dialog");
        await dialog
          .getByLabel("Provider", { exact: true })
          .selectOption({ label: "Native · system voice" }, { timeout: 5000 });
        await dialog
          .getByRole("button", { name: "Add model", exact: true })
          .click();
        await page
          .getByText("Local voice", { exact: true })
          .waitFor({ timeout: 5000 });
        await click("Set default");
        await page
          .getByRole("button", { name: "Delete Local voice" })
          .waitFor({ state: "detached", timeout: 5000 });
        await shot("speech");
        if (process.env.HOOMAN_SCREENSHOTS)
          await page
            .locator("section")
            .filter({ hasText: "Local voice" })
            .last()
            .screenshot({
              path: path.join(
                process.env.HOOMAN_SCREENSHOTS,
                "speech-list.png",
              ),
            });
        await click("Set default");
        await page
          .getByRole("button", { name: "Delete Local voice" })
          .click({ timeout: 5000 });
        await click("Remove model");
        await click("Providers");
        await page.getByLabel("New provider name").fill("Routing");
        await page.getByLabel("Provider type").selectOption("typesafe");
        await click("Add provider");
        await dialog
          .locator("input[type=password]")
          .fill("${secret:typesafe:api-key}", { timeout: 5000 });
        await click("Save");
        await page
          .getByText("Routing", { exact: true })
          .waitFor({ timeout: 5000 });
        await click("Decisions");
        await page.getByLabel("New model name").fill("Voice commands");
        await click("Add model");
        await dialog
          .getByRole("button", { name: "Add model", exact: true })
          .click();
        await page
          .getByText("Voice commands", { exact: true })
          .waitFor({ timeout: 5000 });
        const enabled = page.getByRole("switch", {
          name: "Enable voice decisions",
        });
        assert.equal(await enabled.isChecked(), false);
        await enabled.click();
        await page
          .locator('[aria-label="Enable voice decisions"][aria-checked=true]')
          .waitFor({ timeout: 5000 });
        await shot("decisions");
        await enabled.click();
      }
      await sections
        .getByRole("button", { name: "Voice", exact: true })
        .click();
      await shot("voice");
      assert.equal(
        await page.getByLabel(/Default (speech|voice) model/i).count(),
        0,
      );
      assert.equal(await page.getByLabel("New model name").count(), 0);
      await click("Manage voice models");
      await page
        .getByRole("button", { name: "Edit Pocket TTS" })
        .waitFor({ timeout: 5000 });
      assert.equal(await voiceTab.getAttribute("aria-pressed"), "true");
      await sections
        .getByRole("button", { name: "Voice", exact: true })
        .click();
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
      await page
        .getByText("Global MCP")
        .filter({ hasText: "Current file" })
        .waitFor({ timeout: 5000 });
      const related = page.getByRole("button", {
        name: "Open related file",
        disabled: false,
      });
      await related.click({ timeout: 5000 });
      await page
        .getByText("Project MCP servers are inactive.", { exact: false })
        .waitFor({ timeout: 5000 });
      await page
        .getByText("Project MCP", { exact: false })
        .filter({ hasText: "Current file" })
        .waitFor({ timeout: 5000 });
      await shot(firstRun ? "inactive-mcp-light" : "inactive-mcp-dark");
      await page.getByLabel("New server name").fill("demo");
      await click("Add server");
      const directory = page.getByPlaceholder("./path");
      await directory.fill("/absolute/path");
      await click("Save");
      await page
        .getByText("Start the path with ./ or leave it blank.")
        .waitFor({ timeout: 5000 });
      await shot("mcp-directory");
      await click("Cancel");
      await related.click({ timeout: 5000 });
      await page
        .getByText("Project MCP servers are inactive.", { exact: false })
        .waitFor({ state: "hidden", timeout: 5000 });
      await click("Skills");
      await page.getByText("Hooman skills", { exact: true }).waitFor();
      await click("Back to chat");
      const registry = path.join(home, "projects.json");
      assert.equal(
        JSON.parse(await readFile(registry, "utf8")).projects[cwd]?.trusted,
        false,
      );
      if (!firstRun) {
        // Restoring a chat already skips the prompt. A new chat must also honor the decline.
        await click("New chat");
        await page
          .getByRole("button", { name: /^Explore project/ })
          .waitFor({ timeout: 10000 });
        assert.equal(
          await app.evaluate(() => globalThis.trustPrompts.length),
          0,
        );
        await composer.fill("/trust");
        await composer.press("Enter");
        const deadline = Date.now() + 5000;
        while (
          Date.now() < deadline &&
          !JSON.parse(await readFile(registry, "utf8")).projects[cwd]?.trusted
        )
          await delay(100);
        assert.equal(
          JSON.parse(await readFile(registry, "utf8")).projects[cwd]?.trusted,
          true,
        );
      }
      const prompts = await app.evaluate(() => globalThis.trustPrompts);
      assert.equal(prompts.length, 1);
      assert.ok(prompts[0].detail.includes(cwd));
      assert.equal(prompts[0].defaultId, 0);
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
      await quick.fill("A friendly greeting");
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
      if (!firstRun) {
        for (const [tool, body, choice] of [
          [
            {
              name: "ask_user",
              arguments: {
                question: "Which output?",
                options: ["Outline", "Report"],
              },
            },
            "Hooman is waiting for your input.",
            "Outline",
          ],
          [
            {
              name: "switch_mode",
              arguments: { mode: "agent", reason: "Test approval" },
            },
            "Hooman needs your approval.",
            "Stay in Ask mode",
          ],
        ]) {
          const pending = Promise.withResolvers();
          nextTool = pending.promise;
          await composer.fill("Test " + tool.name);
          await composer.press("Enter");
          await page
            .getByPlaceholder("Queue a follow-up…")
            .waitFor({ timeout: 5000 });
          await app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0].hide(),
          );
          pending.resolve(tool);
          await clickAlert(body);
          await page
            .locator("[data-request-id]:focus")
            .waitFor({ timeout: 5000 });
          assert.equal(
            await page.evaluate(() => window.scrollY),
            0,
            "Revealing a request leaves the app header in view",
          );
          await page
            .getByRole("button", { name: choice, exact: true })
            .click({ timeout: 5000 });
          await composer.waitFor({ timeout: 15000 });
          assert.equal(
            await app.evaluate(() => globalThis.alerts.length),
            0,
            "Focused completions stay silent",
          );
        }
        console.log(
          "Background questions and approvals returned to their pending cards",
        );

        // Never write to the real OS vault. Capture the masked response at the
        // IPC boundary and pass a dismissal to the ACP process instead.
        await app.evaluate(({ ipcMain }) => {
          const channel = "hooman:secret-respond";
          const [handler] = ipcMain.listeners(channel);
          ipcMain.removeListener(channel, handler);
          globalThis.secretReplies = [];
          ipcMain.on(channel, (event, id, answer) => {
            globalThis.secretReplies.push(
              answer === "synthetic-test-input"
                ? "submitted"
                : answer === undefined
                  ? "cancelled"
                  : "unexpected",
            );
            handler(event, id, undefined);
          });
        });
        for (const submit of [false, true]) {
          const pending = Promise.withResolvers();
          nextTool = pending.promise;
          await composer.fill("Test private input");
          await composer.press("Enter");
          await page
            .getByPlaceholder("Queue a follow-up…")
            .fill("Pending draft");
          await app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0].hide(),
          );
          pending.resolve({
            name: "ask_user",
            arguments: {
              secret_name: "smoke-sample",
              question: "Enter the test value",
            },
          });
          await clickAlert("Hooman is waiting for your input.");
          const field = page.locator("input[type=password][data-request-id]");
          await field.waitFor({ timeout: 5000 });
          assert.equal(await page.locator(".compose textarea").count(), 0);
          await shot("secret");
          await field.fill("synthetic-test-input");
          await field.press(submit ? "Enter" : "Escape");
          await composer.waitFor({ timeout: 15000 });
          assert.equal(await composer.inputValue(), "Pending draft");
          assert.ok(
            !(await page.locator("body").innerText()).includes(
              "synthetic-test-input",
            ),
          );
        }
        assert.deepEqual(await app.evaluate(() => globalThis.secretReplies), [
          "cancelled",
          "submitted",
        ]);
        console.log(
          "Masked requests, cancellation and draft preservation passed",
        );

        const designDir = path.join(cwd, ".hooman", "design", "smoke");
        await mkdir(designDir, { recursive: true });
        await writeFile(
          path.join(designDir, "index.html"),
          "<h1>Local preview</h1>",
        );
        await composer.fill("/mode design");
        await composer.press("Enter");
        await page
          .locator("main button")
          .filter({ hasText: /^Design$/ })
          .waitFor({ timeout: 6000 });
        nextTool = Promise.resolve({
          name: "preview_design",
          arguments: { path: ".hooman/design/smoke/index.html" },
        });
        await composer.fill("Preview the sample page");
        await composer.press("Enter");
        const address = page.getByLabel("Browser address");
        await address.waitFor({ timeout: 15000 });
        const inspectPage = () =>
          app.evaluate(async ({ BrowserWindow }) => {
            const [host] = BrowserWindow.getAllWindows();
            const guest = host.contentView.children.find(
              (view) => view.webContents && view.getVisible(),
            );
            if (!guest || guest.webContents.isLoading()) return null;
            return guest.webContents.executeJavaScript(
              "({ text: document.body?.innerText, isolated: !window.hooman && !window.require, width: innerWidth })",
            );
          });
        const waitForPage = async (text) => {
          const until = Date.now() + 10000;
          while (Date.now() < until) {
            const info = await inspectPage();
            if (info?.text?.includes(text)) {
              assert.ok(info.isolated && info.width > 100);
              return;
            }
            await delay(100);
          }
          assert.fail("Embedded page did not display " + text);
        };
        await waitForPage("Local preview");
        await page.setViewportSize({ width: 1184, height: 761 });
        await page.getByTitle("Expand browser").click();
        await page.getByTitle("Restore browser").click();
        await waitForPage("Local preview");
        if (process.env.HOOMAN_SCREENSHOTS) {
          // Native child views are excluded from renderer screenshots.
          const png = await app.evaluate(async ({ BrowserWindow }) => {
            const [host] = BrowserWindow.getAllWindows();
            const guest = host.contentView.children.find(
              (view) => view.getVisible() && view.webContents,
            );
            return (await guest.webContents.capturePage())
              .toPNG()
              .toString("base64");
          });
          await writeFile(
            path.join(process.env.HOOMAN_SCREENSHOTS, "browser.png"),
            Buffer.from(png, "base64"),
          );
        }
        assert.equal(
          await app.evaluate(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
          ),
          1,
        );
        await writeFile(
          path.join(designDir, "index.html"),
          "<h1>Refreshed preview</h1>",
        );
        await waitForPage("Refreshed preview");
        const previewUrl = await address.inputValue();
        await app.evaluate(({ BrowserWindow }, url) => {
          const [host] = BrowserWindow.getAllWindows();
          const guest = host.contentView.children.find(
            (view) => view.getVisible() && view.webContents,
          );
          return guest.webContents.executeJavaScript(
            "location.assign(" + JSON.stringify(url) + ")",
          );
        }, endpoint);
        await delay(200);
        assert.equal(await address.inputValue(), previewUrl);
        await waitForPage("Refreshed preview");
        await page.getByTitle("Toggle browser").click();
        await address.waitFor({ state: "hidden" });
        await page.getByTitle("Toggle browser").click();
        await waitForPage("Refreshed preview");
        await address.fill(endpoint + "/api/tags");
        await address.press("Enter");
        await waitForPage(model);
        await page.getByTitle("Close browser").click();
        await address.waitFor({ state: "hidden" });
        await composer.waitFor({ timeout: 10000 });
        console.log(
          "Isolated embedded design preview, live reload and navigation passed",
        );

        await page.getByTitle("Toggle terminal", { exact: false }).click();
        // xterm's hidden IME textarea may have zero size before first output.
        const shell = page.locator(".xterm.focus");
        await shell.waitFor({ timeout: 10000 });
        await page.keyboard.type("echo terminal-ok > terminal-check.txt");
        await page.keyboard.press("Enter");
        const deadline = Date.now() + 30000;
        const marker = path.join(cwd, "terminal-check.txt");
        while (
          Date.now() < deadline &&
          !(await readFile(marker).catch(() => null))?.length
        )
          await delay(100);
        assert.match(
          (await readFile(marker, "utf8")).replaceAll("\0", ""),
          /terminal-ok/,
        );
        await shot("terminal");
        await page.keyboard.press("Control+f");
        const searchShell = page.getByLabel("Find in terminal");
        await searchShell.fill("terminal-ok", { timeout: 3000 });
        await searchShell.press("Enter");
        await searchShell.press("Escape");
        await shell.waitFor({ timeout: 3000 });
        await page.getByLabel("Resize terminal").press("ArrowUp");
        await page.getByTitle("New terminal").click();
        assert.equal(await page.locator(".xterm").count(), 2);
        await page.getByTitle("Kill terminal").click();
        await page.getByTitle("Hide terminal").click();
        await page.keyboard.press("Control+Backquote");
        await shell.waitFor({ timeout: 5000 });
        assert.equal(await page.locator(".xterm").count(), 1);
        await page.keyboard.type("exit");
        await page.keyboard.press("Enter");
        await page
          .locator(".xterm-rows")
          .getByText(/Shell exited/)
          .first()
          .waitFor({ timeout: 10000 });
        await page.getByTitle("Kill terminal").click();
        console.log(
          "Interactive project shell, multiple terminals and exit passed",
        );

        nextTool = Promise.resolve({
          name: "launch_subagent",
          arguments: { kind: "research", query: assignment },
        });
        await composer.fill("Delegate fixture review");
        await composer.press("Enter");
        await page
          .getByRole("region", { name: "Running subagents" })
          .getByTitle(assignment)
          .click({ timeout: 15000 });
        const child = page.getByRole("region", { name: "Research transcript" });
        await child
          .locator(".markdown-body strong")
          .getByText("fixtures")
          .waitFor({ timeout: 10000 });
        await shot("subagent");
        await child
          .getByRole("button", { name: "Stop Research" })
          .click({ timeout: 5000 });
        await child
          .getByText("stopped", { exact: true })
          .waitFor({ timeout: 10000 });
        await child.getByRole("button", { name: "Back to chat" }).click();
        await composer.waitFor({ timeout: 10000 });
        console.log(
          "Background subagent, streaming transcript and stop passed",
        );
        await composer.fill("Test the prompt suggestion");
        await composer.press("Enter");
        const ghost = page.getByPlaceholder("Add a regression test", {
          exact: true,
        });
        await ghost.waitFor({ timeout: 10000 });
        assert.equal(await ghost.inputValue(), "");
        await ghost.press("Tab");
        assert.equal(await composer.inputValue(), "Add a regression test");
        await composer.fill("");
        console.log(
          "Prompt suggestion reached Desktop and Tab accepted the editable draft",
        );
      }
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
