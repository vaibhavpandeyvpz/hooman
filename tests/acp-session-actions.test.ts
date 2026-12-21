import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { HoomanAcpAgent } from "../src/acp/acp-agent.js";
import { acpSessionsRootPath } from "../src/acp/utils/paths.js";
import {
  patchSessionEntry,
  writeSessionEntry,
} from "../src/acp/sessions/store.js";

test("rename, pin and archive persist independently across ACP instances", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "hooman-actions-"));
  const original = process.env.HOOMAN_HOME;
  process.env.HOOMAN_HOME = home;
  t.after(async () => {
    if (original === undefined) delete process.env.HOOMAN_HOME;
    else process.env.HOOMAN_HOME = original;
    await rm(home, { recursive: true, force: true });
  });
  const root = acpSessionsRootPath();
  const agent = () => new HoomanAcpAgent({ name: "test", version: "0" });
  await writeSessionEntry(root, {
    sessionId: "saved",
    title: "First turn",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    cwd: home,
  });
  const a = agent();
  await a.updateSession({
    sessionId: "saved",
    title: "  My session  ",
    pinned: true,
    archived: true,
  });
  await patchSessionEntry(root, "saved", { title: "Generated title" });
  const b = agent();
  const [row] = (await b.listSessions({})).sessions;
  assert.equal(row?.title, "My session");
  assert.deepEqual(row?._meta, { pinned: true, archived: true });
  await b.updateSession({ sessionId: "saved", archived: false });
  assert.deepEqual((await b.listSessions({})).sessions[0]?._meta, {
    pinned: true,
    archived: false,
  });
  await b.updateSession({ sessionId: "saved", title: "Renamed again" });
  assert.equal((await a.listSessions({})).sessions[0]?.title, "Renamed again");
  await assert.rejects(b.updateSession({ sessionId: "saved", title: " " }));
  await assert.rejects(b.updateSession({ sessionId: "missing", pinned: true }));
});
