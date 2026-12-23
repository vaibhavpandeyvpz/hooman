import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ToolContext } from "@strands-agents/sdk";
import { createAcpBrowserPreviewBackend } from "../src/acp/browser.js";
import { createDesignPreviewTools } from "../src/core/tools/preview.js";
import { setBrowserPreviewBackend } from "../src/core/utils/browser.js";
import { runWithCwd } from "../src/core/utils/cwd-context.js";
import {
  getPreviewServer,
  stopPreviewServer,
} from "../src/core/utils/preview-server.js";

test("preview_design sends open_in_browser once and propagates rejection", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "hooman-preview-"));
  t.after(async () => {
    await stopPreviewServer(cwd);
    await rm(cwd, { recursive: true, force: true });
  });
  await writeFile(join(cwd, "index.html"), "<h1>Preview</h1>");
  const requests: unknown[] = [];
  const agent = {};
  setBrowserPreviewBackend(
    agent,
    createAcpBrowserPreviewBackend(
      {
        async request(method: string, params: unknown) {
          requests.push({ method, params });
          throw new Error("Client cannot open the preview");
        },
      },
      "chat-1",
    ),
  );
  const [preview] = createDesignPreviewTools();
  const result = await runWithCwd(cwd, () =>
    preview!.invoke({ path: "index.html" }, { agent } as ToolContext),
  );
  assert.deepEqual(result, {
    status: "error",
    message: "Client cannot open the preview",
  });
  assert.equal(requests.length, 1);
  assert.partialDeepStrictEqual(requests[0], {
    method: "open_in_browser",
    params: { sessionId: "chat-1" },
  });
  assert.match(
    (requests[0] as { params: { url: string } }).params.url,
    /^http:\/\/127\.0\.0\.1:\d+\/index\.html$/,
  );
  assert.equal(getPreviewServer(cwd), undefined);
});
