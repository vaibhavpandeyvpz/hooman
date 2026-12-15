import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Agent } from "@strands-agents/sdk";
import { createContext } from "../src/core/agent/index.js";

const sessionId = "interrupted";
const compaction = { ratio: 0.9, keep: 20 };

test(
  "an interrupted first turn restores the prompt from disk",
  { timeout: 15000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "hooman-checkpoint-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const coreUrl = new URL("../src/core/agent/index.ts", import.meta.url);
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
      import { Agent, Model } from '@strands-agents/sdk';
      import { createContext } from ${JSON.stringify(coreUrl.href)};
      class BlockedModel extends Model {
        getConfig() { return {}; }
        updateConfig() {}
        async *stream() {
          process.send('model started');
          await new Promise(() => setInterval(() => {}, 1000));
        }
      }
      const { sessionManager } = createContext(${JSON.stringify(sessionId)}, ${JSON.stringify(compaction)}, process.argv[1]);
      const agent = new Agent({ model: new BlockedModel(), sessionManager });
      await agent.invoke('Keep this prompt');
    `,
        root,
      ],
      { stdio: ["ignore", "ignore", "inherit", "ipc"] },
    );
    const exit = once(child, "exit");
    try {
      await Promise.race([
        once(child, "message", { signal: t.signal }),
        exit.then(() => assert.fail("Agent exited before streaming")),
      ]);
    } finally {
      child.kill();
      await exit;
    }

    const { sessionManager } = createContext(sessionId, compaction, root);
    const restored = new Agent({ sessionManager });
    await restored.initialize();
    assert.deepEqual(
      restored.messages.map((message) => message.role),
      ["user"],
    );
    assert.equal(restored.messages[0]?.content[0]?.type, "textBlock");
    assert.equal(restored.messages[0].content[0].text, "Keep this prompt");
  },
);
