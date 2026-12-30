import { build } from "esbuild";
import { chmodSync, cpSync, existsSync } from "node:fs";

// The node-pty npm archive can lose the execute bit on macOS. Fix it
// before development launch and before electron-builder signs the app.
if (process.platform === "darwin") {
  const helper = `node_modules/node-pty/prebuilds/darwin-${process.arch}/spawn-helper`;
  if (existsSync(helper)) chmodSync(helper, 0o755);
}

await build({
  entryPoints: [
    "main/main.ts",
    "main/management-client.ts",
    "main/project-registry.ts",
  ],
  outdir: "dist/main",
  bundle: true,
  platform: "node",
  target: "node24",
  external: ["electron", "zod", "node-pty"],
  format: "esm",
  // Bundled CommonJS dependencies such as proper-lockfile require Node builtins.
  banner: {
    js: 'import { createRequire as nodeRequire } from "node:module"; const require = nodeRequire(import.meta.url);',
  },
  sourcemap: true,
});
cpSync("preload", "dist/preload", { recursive: true });
cpSync("build/icon.png", "dist/main/icon.png");
