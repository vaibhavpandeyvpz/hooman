import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  existingFileReferences,
  resolveMarkdownLink,
} from "../src/vscode/src/markdown-link.js";

const root = fileURLToPath(new URL("../", import.meta.url));

test("resolves the reported relative chat link to an existing file", () => {
  const href = "src/core/skills/built-in/hooman-session-history/SKILL.md";
  const link = resolveMarkdownLink(href, root);
  assert.deepEqual(link, { kind: "path", target: join(root, href) });
  assert.ok(link && statSync(link.target).isFile());
});

test("resolves relative links from the supplied base and decodes escaped paths", () => {
  const base = dirname(join(root, "plans", "today.plan.md"));
  assert.deepEqual(resolveMarkdownLink("../docs/Test%20%23%3F.md#L4", base), {
    kind: "path",
    target: join(root, "docs", "Test #?.md"),
    location: { line: 4, column: 1 },
  });
  const absolute = join(root, "README.md");
  assert.deepEqual(resolveMarkdownLink(absolute, base), {
    kind: "path",
    target: absolute,
  });
  assert.equal(resolveMarkdownLink("#heading", base), null);
});

test("checks relative targets in the supplied directory, ignoring line suffixes", async () => {
  const paths = [
    "README.md:1",
    "./src/cli.ts#L2",
    "src/",
    "./src/__missing__.ts",
    "https://example.org/file.ts",
  ];
  assert.deepEqual(
    await existingFileReferences(paths, root),
    paths.slice(0, 3),
  );
  assert.deepEqual(await existingFileReferences(paths, join(root, "src")), []);
});

test("checks absolute paths without interpreting a missing skill prefix as a file", async () => {
  const paths = [
    `${join(root, "README.md")}#L4`,
    join(root, "src"),
    join(root, "__missing__.ts"),
    "/bump-and-release",
  ];
  assert.deepEqual(
    await existingFileReferences(paths, join(root, "src")),
    paths.slice(0, 2),
  );
});

test("preserves explicit file URIs and external links", () => {
  const target = `${pathToFileURL(join(root, "README.md")).href}#L4`;
  assert.deepEqual(resolveMarkdownLink(target, root), {
    kind: "fileUri",
    target: target.slice(0, -3),
    location: { line: 4, column: 1 },
  });
  for (const url of [
    "https://example.com/query?foo=bar#baz",
    "mailto:user@example.com",
  ]) {
    assert.deepEqual(resolveMarkdownLink(url, root), {
      kind: "external",
      target: url,
    });
  }
});

test("resolves one-based line and column without treating external anchors as locations", () => {
  assert.deepEqual(resolveMarkdownLink("src/cli.ts:42:7", root), {
    kind: "path",
    target: join(root, "src/cli.ts"),
    location: { line: 42, column: 7 },
  });
  const url = "https://example.org/file.ts#L40";
  assert.deepEqual(resolveMarkdownLink(url, root), {
    kind: "external",
    target: url,
  });
});
