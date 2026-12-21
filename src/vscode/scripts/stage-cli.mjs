import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { bundleCli } from "../../../scripts/bundle-cli.mjs";

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = resolve(extensionDir, "../..");
const runtimeDir = join(extensionDir, "runtime");

const rootPackage = JSON.parse(
  await readFile(join(rootDir, "package.json"), "utf8"),
);
const extensionPackage = JSON.parse(
  await readFile(join(extensionDir, "package.json"), "utf8"),
);
if (rootPackage.version !== extensionPackage.version) {
  throw new Error(
    `Root CLI version ${rootPackage.version} does not match extension version ${extensionPackage.version}.`,
  );
}

await bundleCli(runtimeDir);
