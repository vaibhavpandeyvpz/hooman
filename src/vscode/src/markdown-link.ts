import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

export async function existingFileReferences(hrefs: string[], baseDir: string) {
  const checks = await Promise.all(
    hrefs.map(async (href) => {
      // Only check local, unescaped path candidates, not network paths.
      if (!/^[\w.@\\/-]/.test(href) || /^[\\/]{2}|%/.test(href)) return false;
      if (/^[A-Za-z]:[\\/]/.test(href) && !isAbsolute(href)) return false;
      const link = resolveMarkdownLink(href, baseDir);
      if (link?.kind !== "path") return false;
      const info = await stat(link.target).catch(() => null);
      return !!info && (info.isFile() || info.isDirectory());
    }),
  );
  return hrefs.filter((_, index) => checks[index]);
}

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
