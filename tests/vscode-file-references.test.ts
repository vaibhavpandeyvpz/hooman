import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existingFileReferences } from "../src/vscode/src/markdown-link.js";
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
test("distinguishes a technology name from an existing bare filename", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "hooman-file-references-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "README.md"), "");
  const text =
    "we also worked on file path linking to editor opens etc. from transcript, fixing those. but now if I include something e.g., node.js in my prompt, it also gets linked and tried to open a file on lick";
  const references = (source: string) =>
    fileReferences(source)
      .filter((part) => part.file)
      .map((part) => part.value);
  assert.deepEqual(references(text), ["node.js"]);
  assert.deepEqual(await existingFileReferences(references(text), cwd), []);
  assert.deepEqual(
    await existingFileReferences(references("Node.js Next.js README.md"), cwd),
    ["README.md"],
  );
  for (const path of ["./node.js", "node.js:12", "src/node.js", "README.md#L4"])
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
test("preserves existing links and fenced code and marks inline candidates", () => {
  const link = {
    type: "link",
    url: "https://example.org",
    children: [{ type: "inlineCode", value: "a.ts" }],
  };
  const code = { type: "code", value: "src/cli.ts" };
  const technology = { type: "inlineCode", value: "Node.js" };
  const root = {
    type: "root",
    children: [
      link,
      code,
      { type: "inlineCode", value: "src/cli.ts" },
      technology,
    ],
  };
  remarkFileReferences()(root);
  assert.equal(root.children[0], link);
  assert.equal(link.children[0].type, "inlineCode");
  assert.equal(root.children[1], code);
  assert.equal(root.children[2].type, "link");
  assert.deepEqual(root.children[3], {
    type: "link",
    url: "./Node.js",
    data: {
      hProperties: { className: ["file-reference", "file-reference-code"] },
    },
    children: [{ type: "text", value: "Node.js" }],
  });
});
