import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";

// Run after compiling the extension. Exercise the webview without the desktop
// shell, which has its own layout and can mask document-level overflow.
test("wheeling through a long chat keeps tabs and composer in the panel", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 545, height: 766 } });
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head>
        <style>html { --vscode-font-size: 13px; font-size: 13px } body { padding: 0 20px }</style>
        </head><body data-route="/chat" class="vscode-light"><div id="root"></div></body></html>`,
    }),
  );
  await page.goto("http://localhost/");
  const media = join(import.meta.dirname, "../media");
  await page.addStyleTag({ path: join(media, "chat.css") });
  await page.addScriptTag({ path: join(media, "chat.js") });
  await page.evaluate(() => {
    const sessionId = "test";
    const send = (data) =>
      window.dispatchEvent(
        new MessageEvent("message", { data: { sessionId, ...data } }),
      );
    send({
      type: "tabs",
      tabs: [{ sessionId, title: "Long session", busy: false }],
      activeSessionId: sessionId,
    });
    for (let i = 0; i < 24; i++) {
      for (const [sessionUpdate, text] of [
        ["user_message_chunk", "Review commit " + i],
        ["agent_message_chunk", "- More details\n".repeat(15)],
      ]) {
        send({
          type: "update",
          update: {
            sessionUpdate,
            messageId: sessionUpdate + i,
            content: { type: "text", text },
          },
        });
      }
    }
    send({ type: "promptEnd" });
  });

  const atBottom = () => {
    const feed = document.querySelector(".chat-transcript");
    return (
      feed?.scrollTop > 0 &&
      feed.scrollHeight - feed.scrollTop - feed.clientHeight < 2
    );
  };
  const checkLayout = async () => {
    const layout = await page.evaluate(() => ({
      overflow: document.scrollingElement.scrollHeight - innerHeight,
      top: document.querySelector(".extension-tabs").getBoundingClientRect()
        .top,
      bottom:
        innerHeight -
        document.querySelector(".chat-composer").getBoundingClientRect().bottom,
    }));
    assert.deepEqual(layout, { overflow: 0, top: 0, bottom: 0 });
  };
  await page.waitForFunction(atBottom);
  await checkLayout();
  await page.locator(".chat-transcript").hover();
  await page.mouse.wheel(0, -670);
  await page.waitForFunction(() => {
    const feed = document.querySelector(".chat-transcript");
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight > 100;
  });
  await checkLayout();
  await page.mouse.wheel(0, 3500);
  await page.waitForFunction(atBottom);
  await page.mouse.wheel(0, 1200);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await checkLayout();
});

test("follow-up stays a placeholder until Tab, respects edits and rejects stale results", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 340, height: 630 } });
  page.setDefaultTimeout(4000);
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><body data-route="/chat" class="vscode-dark"><div id="root"></div></body>',
    }),
  );
  await page.goto("http://localhost/");
  const media = join(import.meta.dirname, "../media");
  await page.addStyleTag({ path: join(media, "chat.css") });
  await page.addScriptTag({ path: join(media, "chat.js") });
  await page.evaluate(() => {
    window.requests = [];
    window.addEventListener("hooman:request", (e) =>
      window.requests.push(e.detail),
    );
  });
  const sessionId = "main";
  const send = (message) =>
    page.evaluate(
      (data) => window.dispatchEvent(new MessageEvent("message", { data })),
      { sessionId, ...message },
    );
  const end = async (id) => {
    await send({ type: "promptStart" });
    await send({ type: "promptEnd", suggestionId: id });
  };
  const text = "Add a regression test for the empty draft";
  const suggest = async (id) => {
    await end(id);
    await page.waitForFunction(
      (id) =>
        window.requests.some(
          (m) => m.type === "suggest" && m.id === id && !m.cancel,
        ),
      id,
    );
    await send({ type: "suggestion", id, text });
  };
  await send({
    type: "tabs",
    tabs: [{ sessionId, title: "Test", busy: false }],
    activeSessionId: sessionId,
  });
  const draft = page.locator(".chat-composer textarea");
  await suggest("first");
  assert.equal(await draft.getAttribute("placeholder"), text);
  assert.equal(await draft.inputValue(), "");
  await draft.press("Enter");
  assert.equal(
    await page.evaluate(() => window.requests.some((m) => m.type === "prompt")),
    false,
  );
  await draft.press("Tab");
  assert.equal(await draft.inputValue(), text);
  await draft.press("Enter");
  assert.equal(
    await page.evaluate(
      () => window.requests.find((m) => m.type === "prompt")?.text,
    ),
    text,
  );
  await suggest("second");
  await draft.press("Escape");
  assert.equal(await draft.getAttribute("placeholder"), "Ask Hooman…");
  await end("third");
  await page.waitForFunction(() =>
    window.requests.some((m) => m.id === "third" && !m.cancel),
  );
  await draft.fill("My draft");
  assert.ok(
    await page.evaluate(() =>
      window.requests.some((m) => m.id === "third" && m.cancel),
    ),
  );
  await send({ type: "suggestion", id: "third", text });
  assert.equal(await draft.inputValue(), "My draft");
  await draft.fill("");
  await send({ type: "queue", items: [{ id: "item", text: "queued" }] });
  await end("queued");
  await page.waitForTimeout(380);
  assert.equal(
    await page.evaluate(
      () =>
        window.requests.filter((m) => m.type === "suggest" && !m.cancel).length,
    ),
    3,
  );
  assert.equal(await draft.getAttribute("placeholder"), "Ask Hooman…");
});

test("goal status follows live replacements and clears on turn end", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 340, height: 620 } });
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><body data-route="/chat" class="vscode-dark"><div id="root"></div></body>',
    }),
  );
  await page.goto("http://localhost/");
  const media = join(import.meta.dirname, "../media");
  await page.addStyleTag({ path: join(media, "chat.css") });
  await page.addScriptTag({ path: join(media, "chat.js") });
  const sessionId = "live";
  const send = (message) =>
    page.evaluate(
      (data) => window.dispatchEvent(new MessageEvent("message", { data })),
      { sessionId, ...message },
    );
  const goal = (goal, phase, attempt = 1) =>
    send({
      type: "update",
      update: {
        sessionUpdate: "session_info_update",
        _meta: { "hoomanjs/goal": { goal, phase, attempt, maxAttempts: 5 } },
      },
    });
  await send({
    type: "tabs",
    tabs: [{ sessionId, title: "Notes", busy: true }],
    activeSessionId: sessionId,
  });
  await send({ type: "promptStart" });
  await goal("First goal", "refining", 2);
  assert.equal(await page.getByText("Attempt 2/5").count(), 1);
  await goal("Updated goal", "replaced");
  assert.equal(await page.getByText("Goal updated").count(), 1);
  assert.equal(await page.getByText("Attempt 1/5").count(), 1);
  assert.equal(await page.getByText("First goal").count(), 0);
  await goal("Updated goal", "evaluating");
  assert.equal(await page.getByText("Evaluating goal…").count(), 1);
  await send({ type: "promptEnd" });
  assert.equal(await page.getByText("Updated goal").count(), 0);
});

test("subagents stream separately, preserve expanded transcripts and stop only the selected run", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 370, height: 720 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>html {font-size:13px;--vscode-font-size:13px;--vscode-font-family:Arial;--vscode-foreground:#d4d4d4;--vscode-descriptionForeground:#aaa;--vscode-editor-background:#1e1e1e;--vscode-sideBar-background:#222;--vscode-panel-border:#555;--vscode-textLink-foreground:#69aef5}body{background:#222;color:#ccc}</style><body data-route="/chat" class="vscode-dark"><div id="root"></div></body>',
    }),
  );
  await page.goto("http://localhost/");
  const media = join(import.meta.dirname, "../media");
  await page.addStyleTag({ path: join(media, "chat.css") });
  await page.addScriptTag({ path: join(media, "chat.js") });
  const sessionId = "agents";
  const send = (message) =>
    page.evaluate(
      (data) => window.dispatchEvent(new MessageEvent("message", { data })),
      { sessionId, ...message },
    );
  await page.evaluate(() =>
    window.addEventListener("hooman:request", (e) => {
      window.lastRequest = e.detail;
    }),
  );
  await send({
    type: "tabs",
    tabs: [{ sessionId, title: "Review changes", busy: true }],
    activeSessionId: sessionId,
  });
  await send({ type: "promptStart" });
  const start = Date.now() - 8000;
  const run = (
    id,
    name,
    query,
    status = "running",
    output = "Reading the changed files",
  ) =>
    send({
      type: "update",
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: id,
        title: name,
        status: status === "running" ? "in_progress" : "completed",
        _meta: {
          "hoomanjs/subagent": {
            id: "run-" + id,
            toolUseId: id,
            name,
            kind: "review",
            query,
            status,
            startedAt: start,
            finishedAt: status === "running" ? undefined : Date.now(),
            thinkingTokens: 14,
            entries: [
              {
                id: 1,
                at: start,
                type: "thinking",
                text: "Comparing the two revisions",
              },
              {
                id: 2,
                at: start + 3000,
                toolUseId: "read",
                type: "call",
                tool: "read_file",
                text: '{"path":"src/main.ts"}',
              },
              {
                id: 3,
                at: start + 4000,
                toolUseId: "read",
                type: "result",
                tool: "read_file",
                text: "export const result = 1;",
              },
              { id: 4, at: start + 4500, type: "output", text: output },
            ],
          },
        },
      },
    });
  const assignment = "Check the new plugin loader for errors";
  await run("a", "Code Review", assignment);
  await run("b", "Research", "Look up existing test fixtures");
  const bar = page.getByRole("region", { name: "Running subagents" });
  const draft = page.locator(".chat-composer textarea");
  await draft.fill("Remember the test fixtures");
  await bar.getByTitle(assignment).click();
  await run("a", "Code Review", assignment, "running", "Found two references");
  const transcript = page.getByRole("region", {
    name: "Code Review transcript",
  });
  await transcript.getByText("Found two references").waitFor();
  assert.equal(await page.getByRole("textbox").count(), 0);
  await transcript.getByTitle("Next subagent").click();
  await page
    .getByRole("region", { name: "Research transcript" })
    .getByTitle("Previous subagent")
    .click();
  await transcript.getByTitle("Find in transcript").click();
  const find = transcript.getByRole("searchbox");
  await find.fill("references");
  await find.press("Escape");
  await transcript.getByText("Found two references").waitFor();
  await transcript.locator(".tool-card button").first().click();
  await run(
    "a",
    "Code Review",
    assignment,
    "running",
    "Found **two references** in `src/main.ts`.",
  );
  await transcript
    .locator(".markdown-body strong")
    .getByText("two references")
    .waitFor();
  await transcript.getByText("export const result = 1;").waitFor();
  await transcript.getByText(/Thought for/).click();
  await transcript.getByText("Comparing the two revisions").waitFor();
  assert.equal(
    await transcript.getByTitle("Add prompt text to composer").count(),
    0,
  );
  assert.equal(await transcript.getByTitle("Fork chat").count(), 0);
  assert.match(await transcript.innerText(), /14 thinking tokens/);
  assert.match(await transcript.innerText(), /read_file/);
  assert.equal(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    true,
  );
  await transcript.getByRole("button", { name: "Stop Code Review" }).click();
  assert.deepEqual(await page.evaluate(() => window.lastRequest), {
    type: "stopSubagent",
    sessionId,
    id: "run-a",
  });
  await run("a", "Code Review", assignment, "stopped");
  await transcript.getByText("stopped", { exact: true }).waitFor();
  await transcript.getByTitle("Back to chat (Esc)").focus();
  await page.keyboard.press("Escape");
  assert.equal(await draft.inputValue(), "Remember the test fixtures");
  assert.equal(
    await draft.evaluate((el) => el === document.activeElement),
    true,
  );
  assert.equal(await bar.getByTitle(assignment).count(), 0);
  assert.equal(
    await bar.getByRole("button", { name: "Stop Research" }).count(),
    1,
  );
  await run(
    "b",
    "Research",
    "Look up existing test fixtures",
    "completed",
    "Finished research",
  );
  assert.equal(await bar.count(), 0);
  await page.getByTitle("Look up existing test fixtures").click();
  await page.getByText("Finished research").waitFor();
  assert.deepEqual(errors, []);
});
