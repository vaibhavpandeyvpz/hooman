export function browserUrl(raw: string, design = false) {
  const url = URL.parse(raw);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Enter an HTTP or HTTPS address without credentials.");
  if (
    design &&
    (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port)
  )
    throw Error("Expected a local design preview.");
  return url;
}
