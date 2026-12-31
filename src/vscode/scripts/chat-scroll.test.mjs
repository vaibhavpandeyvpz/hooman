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
