// Prints every entry path in a VSIX (zip) archive, one per line.
// Used by CD instead of `unzip -l`, which is not available on every runner image.
import yauzl from "yauzl";

const vsix = process.argv[2];
if (!vsix) {
  console.error("Usage: node scripts/list-vsix.mjs <file.vsix>");
  process.exit(1);
}

const zipfile = await yauzl.openPromise(vsix);
for await (const entry of zipfile.eachEntry()) {
  process.stdout.write(`${entry.fileName}\n`);
}
