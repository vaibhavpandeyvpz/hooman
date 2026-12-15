import { isAbsolute, resolve } from "node:path";

export function resolveMarkdownLink(href: string, baseDir: string) {
  const fileUri = /^file:/i.test(href);
  if (
    !fileUri &&
    /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:)/i.test(href) &&
    !isAbsolute(href)
  ) {
    return { kind: "external", target: href } as const;
  }
  const suffix = href.match(/(?:#L([1-9]\d*)|:([1-9]\d*)(?::([1-9]\d*))?)$/i);
  const at = suffix
    ? {
        location: {
          line: Number(suffix[1] ?? suffix[2]),
          column: Number(suffix[3] ?? 1),
        },
      }
    : {};
  if (suffix) href = href.slice(0, suffix.index);
  if (fileUri)
    return {
      kind: "fileUri",
      target: href.replace(/^file:/i, "file:"),
      ...at,
    } as const;
  let path = href.split(/[?#]/, 1)[0];
  if (!path) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A literal percent sign in a path need not be URL-encoded.
  }
  return {
    kind: "path",
    ...at,
    target: isAbsolute(path) ? path : resolve(baseDir, path),
  } as const;
}
