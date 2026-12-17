export async function readApiKey(reference: string) {
  const [{ secrets }, { secretParts }] = await Promise.all([
    import("./index.js"),
    import("./reference.js"),
  ]);
  const parts = secretParts.safeParse(reference.split(":"));
  if (!parts.success) throw Error("Invalid API key secret reference.");
  const bytes = await secrets.get(...parts.data);
  try {
    const key = bytes?.toString("utf8").trim();
    if (!key) throw Error("API key unavailable. Check Hooman secrets.");
    return key;
  } finally {
    bytes?.fill(0);
  }
}
