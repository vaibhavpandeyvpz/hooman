import { assertInvalidInput } from "./fixtures/invalid-input.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { getModeTools } from "../src/core/modes/definitions.js";
import { createComputerTool } from "../src/core/tools/computer.js";

test("computer is Agent-only and validates sessions and batches before execution", async () => {
  assert.ok(getModeTools("agent")?.includes("computer"));
  for (const mode of ["ask", "plan", "design"] as const)
    assert.ok(!getModeTools(mode)?.includes("computer"));
  const computer = createComputerTool();
  for (const invalid of [
    {},
    { end: true },
    { session: "../bad", end: true },
    { commands: [] },
    { commands: [{ command: "session" }] },
    { commands: [{ command: "status" }], session: "run-1", end: true },
    { commands: [{ command: "status" }], headed: true },
  ])
    await assertInvalidInput(computer, invalid);
});

test(
  "computer starts an untraced session, stops on failure and ends cleanly",
  {
    skip:
      process.env.HOOMAN_DESKTOP_TEST !== "1" &&
      "Requires Agent Desktop and an interactive desktop",
  },
  async () => {
    const computer = createComputerTool();
    const first = await computer.invoke({ commands: [{ command: "status" }] });
    assert.ok(first.session);
    const session = first.session;
    try {
      const status = first.results?.[0]?.data;
      assert.ok(status && typeof status === "object" && !Array.isArray(status));
      assert.equal(status.session_id, session);
      assert.equal(status.tracing, false);
      const batch = await computer.invoke({
        session,
        commands: [
          { command: "status" },
          {
            command: "snapshot",
            args: { app: "HoomanMissingApp-" + process.pid },
          },
          { command: "status" },
        ],
      });
      assert.ok(batch.results && batch.results.length === 2);
      assert.equal(batch.results[0].ok, true);
      assert.equal(batch.results[1].ok, false);
      assert.equal(batch.skipped, 1);
    } finally {
      assert.deepEqual(await computer.invoke({ session, end: true }), {
        session,
        ended: true,
      });
    }
  },
);
