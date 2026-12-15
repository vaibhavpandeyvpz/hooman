import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fileReferences,
  remarkFileReferences,
} from "../src/vscode/webview/lib/file-references.js";
test("does not link fractions, prose, domain paths, or partial filenames", () => {
  const text = "and/or yes/no 1/2 www.example.com/file.ts config.json.bak";
  assert.deepEqual(fileReferences(text), [{ value: text }]);
  for (const path of [
    "docs/",
    "./bin/tool",
    "C:\\dir\\tool.ts:3",
    "src/config.yml",
    "dir/tool:3",
  ])
    assert.deepEqual(fileReferences(path), [{ value: path, file: true }]);
});
test("preserves punctuation, URLs and text around file references", () => {
  const text =
    "See (src/cli.ts:42:7), README.md#L4 or docs/. Not https://example.com/file.ts.";
  const parts = fileReferences(text);
  assert.equal(parts.map((p) => p.value).join(""), text);
  assert.deepEqual(
    parts.filter((p) => p.file).map((p) => p.value),
    ["src/cli.ts:42:7", "README.md#L4", "docs/"],
  );
});
test("links inline paths but leaves existing links and fenced code alone", () => {
  const link = {
    type: "link",
    url: "https://example.org",
    children: [{ type: "inlineCode", value: "a.ts" }],
  };
  const code = { type: "code", value: "src/cli.ts" };
  const root = {
    type: "root",
    children: [link, code, { type: "inlineCode", value: "src/cli.ts" }],
  };
  remarkFileReferences()(root);
  assert.equal(root.children[0], link);
  assert.equal(link.children[0].type, "inlineCode");
  assert.equal(root.children[1], code);
  assert.equal(root.children[2].type, "link");
});
