import { build } from "esbuild";
import { cpSync } from "node:fs";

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
  external: ["electron", "zod"],
  format: "esm",
  sourcemap: true,
});
cpSync("preload", "dist/preload", { recursive: true });
cpSync("../vscode/media/icon.png", "dist/main/icon.png");
