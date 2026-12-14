import { isAbsolute, resolve } from "node:path";

export function resolveMarkdownLink(href: string, baseDir: string) {
  // VS Code's Uri.parse defaults scheme-less strings to file URIs rooted at /.
  if (/^file:/i.test(href)) {
    return {
      kind: "fileUri",
      target: href.replace(/^file:/i, "file:"),
    } as const;
  }
  if (/^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:)/i.test(href) && !isAbsolute(href)) {
    return { kind: "external", target: href } as const;
  }
  let path = href.split(/[?#]/, 1)[0];
  if (!path) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A literal percent sign in a path need not be URL-encoded.
  }
  return {
    kind: "path",
    target: isAbsolute(path) ? path : resolve(baseDir, path),
  } as const;
}
