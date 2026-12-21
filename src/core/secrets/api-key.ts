export async function readApiKey(reference: string) {
  const [{ secrets }, { secretParts }] = await Promise.all([
    import("./index.js"),
    import("./reference.js"),
  ]);
  const parts = secretParts.safeParse(reference.split(":"));
  if (!parts.success)
    throw Error("Invalid credential reference. Expected service:name.");
  const bytes = await secrets.get(...parts.data).catch(() => {
    throw Error("Cannot access Hooman secrets. Check the OS credential store.");
  });
  try {
    const key = bytes?.toString("utf8");
    if (!key) throw Error("Credential unavailable. Check hooman secret list.");
    return key;
  } finally {
    bytes?.fill(0);
  }
}
