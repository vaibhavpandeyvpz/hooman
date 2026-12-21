// Bundles the extension host (src/extension.ts + its relative imports) into a
// single out/extension.js. `vscode` and other Node built-ins stay external;
// everything else (including @agentclientprotocol/sdk and its zod dependency)
// gets inlined so the packaged .vsix ships without a node_modules directory.
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

/** Mirrors the `esbuild-problem-matchers#onEnd` pattern from VS Code's own
 * extension samples, so `.vscode/tasks.json` can track watch build state. */
const watchLogPlugin = {
  name: "watch-log",
  setup(build) {
    build.onStart(() => {
      console.log("[watch] build started");
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(
          `> ${location ? `${location.file}:${location.line}:${location.column}: ` : ""}error: ${text}`,
        );
      }
      console.log("[watch] build finished");
    });
  },
};

/** @type {import("esbuild").BuildOptions} */
const options = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  define: { HOOMAN_DEV_BUILD: JSON.stringify(watch) },
  outfile: "out/extension.js",
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: true,
  external: ["vscode"],
  logLevel: "silent",
  plugins: [
    watchLogPlugin,
    {
      name: "staged-keyring",
      setup(build) {
        // Keep native bindings next to the platform packages staged with the CLI.
        build.onResolve({ filter: /^@napi-rs\/keyring$/ }, () => ({
          path: watch
            ? "@napi-rs/keyring"
            : "../runtime/node_modules/@napi-rs/keyring",
          external: true,
        }));
      },
    },
  ],
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
