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
const server = createServer((req, res) => {
  req.resume();
  if (req.url === "/api/tags")
    return res.end(JSON.stringify({ models: [{ name: model, model }] }));
  if (req.url === "/api/chat") {
    res.setHeader("Content-Type", "application/x-ndjson");
    for (const [content, done] of [
      ["Smoke ", false],
      ["passed", false],
      ["", true],
    ])
      res.write(
        JSON.stringify({
          model,
          created_at: new Date().toISOString(),
          message: { role: "assistant", content },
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
    try {
      if (firstRun) {
        await page.getByLabel("Model provider").selectOption("ollama");
        await page.getByLabel("Base URL").fill(endpoint);
        await page.getByRole("button", { name: "Continue" }).click();
      }
      const composer = page.getByPlaceholder("Ask Hooman…");
      await composer.waitFor();
      assert.ok((await page.getByTitle(cwd, { exact: true }).count()) > 0);
      if (firstRun) {
        await composer.fill("Describe the smoke test");
        await composer.press("Enter");
      }
      await page
        .getByRole("log")
        .getByText("Smoke passed", { exact: true })
        .last()
        .waitFor();
      await composer.waitFor();
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("tab", { name: "Providers" }).click();
      await page.getByText("Ollama", { exact: true }).first().waitFor();
      assert.deepEqual(errors, []);
      console.log(
        firstRun
          ? "Setup, chat and settings passed"
          : "Restart and session replay passed",
      );
    } catch (error) {
      console.error(errors, await page.locator("body").innerText());
      throw error;
    } finally {
      await app.close();
    }
  }
} finally {
  server.close();
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}
