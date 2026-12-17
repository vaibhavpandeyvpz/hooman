import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("native marker follows activation and preserves existing groups and pinned tabs", async () => {
  const source = await readFile(
    new URL(
      "../src/core/skills/built-in/hooman-computer-use/tab-highlight/worker.js",
      import.meta.url,
    ),
    "utf8",
  );
  const tabs = [
    { id: 1, groupId: -1 },
    { id: 2, groupId: -1 },
    { id: 3, groupId: 42 },
    { id: 4, groupId: -1, pinned: true },
  ];
  const ignored = { addListener() {} };
  let activate!: () => void;
  let active = tabs[0];
  let saved = {};
  const context = {
    chrome: {
      runtime: { onInstalled: ignored, onStartup: ignored },
      windows: { onFocusChanged: ignored },
      storage: {
        session: {
          get: () => saved,
          set: (value: object) => (saved = value),
          remove: () => (saved = {}),
        },
      },
      tabs: {
        onActivated: { addListener: (fn: () => void) => (activate = fn) },
        query: ({ groupId }: { groupId?: number }) =>
          groupId === undefined
            ? [active]
            : tabs.filter((t) => t.groupId === groupId),
        group: ({ tabIds }: { tabIds: number }) =>
          (tabs[tabIds - 1]!.groupId = 7),
        ungroup: (id: number) => (tabs[id - 1]!.groupId = -1),
      },
      tabGroups: {
        TAB_GROUP_ID_NONE: -1,
        get: () => ({ title: "Hooman", color: "blue" }),
        update: (_id: number, group: { title: string; color: string }) =>
          labels.push(group.title + "/" + group.color),
      },
    },
  };
  const labels: string[] = [];
  const pending = runInNewContext(source + "\n;() => pending", context);
  for (const tab of tabs) {
    active = tab;
    activate();
    await pending();
    assert.deepEqual(
      tabs.map((t) => t.groupId),
      [tab.id === 1 ? 7 : -1, tab.id === 2 ? 7 : -1, 42, -1],
    );
  }
  assert.deepEqual(labels, ["Hooman/blue", "Hooman/blue"]);
});
