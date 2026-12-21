#!/usr/bin/env node
// Stage the host Node binary and the CLI with its platform-specific native dependencies.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  chmodSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const DESKTOP_ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(DESKTOP_ROOT, "resources", "runtime");

const rootPackageJson = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"),
);
const requiredNodeRange = rootPackageJson.engines?.node;
const nodeVersion = process.version;
if (requiredNodeRange && !nodeVersion.startsWith("v24")) {
  console.error(
    `Expected a Node 24 runtime (root engines.node: ${requiredNodeRange}), got ${nodeVersion}.`,
  );
  process.exit(1);
}

if (!existsSync(path.join(REPO_ROOT, "dist", "cli.js"))) {
  console.error(
    "Root dist/cli.js not found — run `npm run build` at the repo root first.",
  );
  process.exit(1);
}

console.log(
  `Staging runtime: node ${nodeVersion}, ${process.platform}/${process.arch}`,
);

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
const appDir = path.join(OUT_DIR, "app");
mkdirSync(appDir, { recursive: true });

// Compiled application code + copied runtime assets.
cpSync(path.join(REPO_ROOT, "dist"), path.join(appDir, "dist"), {
  recursive: true,
});

// Keep transitive optional packages (notably libSQL and keyring native bindings).
for (const file of ["package.json", "package-lock.json"]) {
  cpSync(path.join(REPO_ROOT, file), path.join(appDir, file));
}
if (!process.env.npm_execpath)
  throw new Error("Run via npm run desktop:stage-runtime");
execFileSync(
  process.execPath,
  [
    process.env.npm_execpath,
    "ci",
    "--omit=dev",
    "--no-audit",
    "--no-fund",
    "--allow-remote=all",
  ],
  {
    cwd: appDir,
    stdio: "inherit",
    env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  },
);
const modules = path.join(appDir, "node_modules");
if (process.platform !== "darwin" || process.arch !== "arm64") {
  rmSync(path.join(modules, "mlex.js"), { recursive: true, force: true });
}
// The offline llama.cpp source archive is only used for rebuilding from source.
rmSync(path.join(modules, "node-llama-cpp", "llama", "gitRelease.bundle"), {
  force: true,
});

// Copy the exact running Node binary rather than depending on a system install.
const nodeDest = path.join(
  OUT_DIR,
  process.platform === "win32" ? "node.exe" : "node",
);
cpSync(process.execPath, nodeDest);
chmodSync(nodeDest, 0o755);

// Skills use npx. Ship the npm CLI beside Node so a standalone install
// does not depend on a globally installed development environment.
const npmRoot = path.dirname(
  path.dirname(realpathSync(process.env.npm_execpath)),
);
if (!existsSync(path.join(npmRoot, "bin", "npx-cli.js")))
  throw new Error("Cannot locate npx in the build's npm installation");
cpSync(npmRoot, path.join(OUT_DIR, "node_modules", "npm"), { recursive: true });
for (const tool of ["npm", "npx"]) {
  if (process.platform === "win32") {
    cpSync(
      path.join(npmRoot, "bin", tool + ".cmd"),
      path.join(OUT_DIR, tool + ".cmd"),
    );
  } else {
    const launcher = path.join(OUT_DIR, tool);
    writeFileSync(
      launcher,
      '#!/bin/sh\nexec node "$(dirname "$0")/node_modules/npm/bin/' +
        tool +
        '-cli.js" "$@"\n',
    );
    chmodSync(launcher, 0o755);
  }
}

// Provenance manifest.
const nodeHash = createHash("sha256")
  .update(readFileSync(process.execPath))
  .digest("hex");
const manifest = {
  builtAt: new Date().toISOString(),
  platform: process.platform,
  arch: process.arch,
  nodeVersion,
  nodeSha256: nodeHash,
  rootVersion: rootPackageJson.version,
};
writeFileSync(
  path.join(OUT_DIR, "manifest.json"),
  JSON.stringify(manifest, null, 2),
);

console.log(`Staged runtime at ${OUT_DIR}`);
console.log(JSON.stringify(manifest, null, 2));
