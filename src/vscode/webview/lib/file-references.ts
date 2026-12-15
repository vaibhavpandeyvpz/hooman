// Look for path-shaped tokens or filenames that can carry a line reference.
const candidate =
  /(?<![^\s('"`\[])(?:(?:[A-Za-z]:)?(?:[\w.@-]*[\\/])+[\w.@-]*|[\w.-]+\.(?:tsx?|jsx?|json|md|py|css|html|ya?ml|toml|rs|go|sh|txt))(?:#L[1-9]\d*|:[1-9]\d*(?::[1-9]\d*)?)?(?=$|[\s)'"`\],;!]|\.(?![\w.-]))/gi;

export function fileReferences(text: string) {
  const parts: { value: string; file?: boolean }[] = [];
  let offset = 0;
  for (const match of text.matchAll(candidate)) {
    const value = match[0].replace(/\.+$/, "");
    if (
      !value ||
      value === "/" ||
      value === "\\" ||
      value.startsWith("//") ||
      value.includes("://") ||
      !/[\w]/.test(value)
    )
      continue;
    const path = value.replace(/(?:#L\d+|:\d+(?::\d+)?)$/i, "");
    if (/^www\./i.test(path)) continue;
    // Avoid checking common slash-separated prose such as yes/no and 1/2.
    if (
      /[\\/]/.test(path) &&
      !/^(?:\.{1,2}[\\/]|[\\/]|[A-Za-z]:[\\/])/.test(path) &&
      !/[\\/]$|[\\/][^\\/]*\.\w+$/.test(path) &&
      path === value
    )
      continue;
    if (match.index > offset)
      parts.push({ value: text.slice(offset, match.index) });
    parts.push({ value, file: true });
    offset = match.index + value.length;
  }
  if (offset < text.length) parts.push({ value: text.slice(offset) });
  return parts;
}

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  url?: string;
  data?: unknown;
};
export function remarkFileReferences() {
  function walk(node: Node) {
    if (
      !node.children ||
      ["link", "linkReference", "code", "html"].includes(node.type)
    )
      return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" && child.type !== "inlineCode") {
        walk(child);
        return [child];
      }
      const parts = fileReferences(child.value ?? "");
      if (child.type === "inlineCode" && !(parts.length === 1 && parts[0].file))
        return [child];
      return parts.map(({ value, file }) =>
        file
          ? {
              type: "link",
              url: "./" + encodeURIComponent(value),
              data: {
                hProperties: {
                  className:
                    child.type === "inlineCode"
                      ? ["file-reference", "file-reference-code"]
                      : ["file-reference"],
                },
              },
              children: [{ type: "text", value }],
            }
          : { type: "text", value },
      );
    });
  }
  return walk;
}
