// Native release builds share this runtime. The public npm library keeps its
// module tree and types. Build with the dependencies for the target OS/CPU.
import { copyBundledAssets } from "./copy-bundled-assets.mjs";
import { build } from "esbuild";
import {
  readdirSync,
  statSync,
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dirname, "..");
const modules = join(root, "node_modules");
const target = process.platform + "-" + process.arch;
const slash = (p) => p.split(sep).join("/");

// Workers are started by path in separate processes. Keep the entry paths
// stable while letting esbuild share code and lazy imports across them.
const entryPoints = {
  cli: "dist/cli.js",
  audio: "dist/core/audio-cpp/worker.js",
  notifications: "dist/core/notifications/worker.js",
  pcm: "dist/core/tts/playback/pcm.js",
  vision: "dist/core/vision/worker.js",
  voice: "dist/core/voice/audio/worker.js",
  bindingTest:
    "node_modules/node-llama-cpp/dist/bindings/utils/testBindingBinary.js",
  audioEngine: "node_modules/audio-cpp-node/dist/worker.js",
  "xhr-sync-worker":
    "node_modules/jsdom/lib/jsdom/living/xhr/xhr-sync-worker.js",
};

// Keep file-relative lookups anchored to the source module. All generated
// ESM chunks live directly under dist, regardless of which entry loads them.
const locations = {
  name: "runtime-paths",
  setup(builder) {
    builder.onLoad(
      {
        filter:
          /[/\\](dist|node_modules[/\\](ink|css-tree|@ozymandiasthegreat|node-llama-cpp|google-gax|@grpc|jsdom|audio-cpp-node))[/\\].*\.js$/,
      },
      ({ path }) => {
        const name = slash(relative(root, path));
        if (
          name.startsWith("node_modules/") &&
          !/^node_modules\/(ink|css-tree|@ozymandiasthegreat|node-llama-cpp|google-gax|@grpc|jsdom|audio-cpp-node)\//.test(
            name,
          )
        )
          return;
        let contents = readFileSync(path, "utf8");
        const url =
          "new URL(" +
          JSON.stringify(slash(relative(join(root, "dist"), path))) +
          ",__hoomanBase)";
        const dir =
          'require("node:url").fileURLToPath(new URL(".",' + url + "))";
        contents = contents
          .replaceAll("import.meta.url", url + ".href")
          .replaceAll("import.meta.dirname", dir);
        if (
          /^node_modules\/(google-gax|@grpc|jsdom)\//.test(name) &&
          contents.includes("__dirname")
        ) {
          contents = "const __dirname=" + dir + ";\n" + contents;
        }
        return { contents };
      },
    );
  },
};

// Include the license and attribution text of dependencies inlined into JS.
// Combining the notices avoids recreating their directory trees.
function writeNotices(dist, builds) {
  const packages = new Set();
  for (const { metafile } of builds) {
    for (const name of Object.keys(metafile.inputs)) {
      const match = name.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/);
      if (match) packages.add(match[1]);
    }
  }
  const texts = new Map();
  for (const folder of [...packages].sort()) {
    const path = join(root, folder);
    for (const file of readdirSync(path).filter((name) =>
      /^(licen[cs]e|notice)(\.md|\.txt)?$/i.test(name),
    )) {
      if (!statSync(join(path, file)).isFile()) continue;
      const content = readFileSync(join(path, file), "utf8").trim();
      if (!texts.has(content)) texts.set(content, []);
      texts.get(content).push(folder.split("node_modules/").at(-1));
    }
  }
  writeFileSync(
    join(dist, "THIRD_PARTY_NOTICES.txt"),
    Array.from(texts, ([text, names]) => names.join(", ") + "\n\n" + text).join(
      "\n\n---\n\n",
    ),
  );
}

export async function bundleCli(out) {
  const dist = join(out, "dist");
  const deps = join(out, "node_modules");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  const options = {
    absWorkingDir: root,
    bundle: true,
    platform: "node",
    target: "node24",
    metafile: true,
    legalComments: "eof",
    minifyWhitespace: true,
  };
  const result = await build({
    ...options,
    entryPoints,
    outdir: dist,
    format: "esm",
    splitting: true,
    alias: { punycode: "punycode/" },
    outExtension: { ".js": ".mjs" },
    plugins: [locations],
    banner: {
      js: 'import {createRequire as __hoomanRequire} from "node:module"; const __hoomanBase=import.meta.url, require=__hoomanRequire(__hoomanBase);',
    },
    // Native loaders, platform binaries, and libraries with their own workers.
    external: [
      "@napi-rs/keyring",
      "@reflink/reflink",
      "@picovoice/*",
      "audio-cpp-node",
      "node-screenshots",
      "@ai-ecoverse/wasm-webrtc-audio-processing",
      "mlex.js",
      "libsql",
      "playwright",
      "@node-llama-cpp/*",
      // Optional peers, not installed by Hooman.
      "@audio/decode-ape",
      "electron",
      "react-devtools-core",
      "@aws-sdk/client-s3",
      "@aws-sdk/client-s3vectors",
    ],
  });
  for (const [name, source] of Object.entries(entryPoints)) {
    const stub = join(
      out,
      name === "xhr-sync-worker" ? "dist/xhr-sync-worker.js" : source,
    );
    mkdirSync(dirname(stub), { recursive: true });
    const file = slash(relative(dirname(stub), join(dist, name + ".mjs")));
    writeFileSync(
      stub,
      (name === "cli" ? "#!/usr/bin/env node\n" : "") +
        "import " +
        JSON.stringify(file.startsWith(".") ? file : "./" + file) +
        ";\n",
      { mode: 0o755 },
    );
  }
  const copy = (file) =>
    cpSync(join(root, file), join(out, file), {
      recursive: true,
      filter: (p) => !p.endsWith(".map") && !p.endsWith(".d.ts"),
    });
  copy("package.json");
  copy("LICENSE");
  await copyBundledAssets(dist);

  // Packages loaded by filename, import.meta.resolve, native loaders or child
  // processes. Never copy an entire development node_modules tree.
  const include = [
    "@napi-rs/keyring",
    "@napi-rs/keyring-" + target + "*",
    "@reflink/reflink",
    "@reflink/reflink-" + target + "*",
    "node-screenshots",
    "node-screenshots-" + target + "*",
    "libsql",
    "@neon-rs/load",
    "detect-libc",
    "@libsql/" + target + "*",
    "@node-llama-cpp/" +
      process.platform.replace("win32", "win").replace("darwin", "mac") +
      "-" +
      process.arch +
      "*",
    "node-llama-cpp/{package.json,LICENSE,llama/grammars,llama/llama.cpp.info.json,llama/binariesGithubRelease.json}",
    ...(target === "darwin-arm64" ? ["mlex.js"] : []),
    "agent-desktop/{package.json,lib,bin/agent-desktop,bin/*-" + target + "*}",
    "agent-browser/{package.json,bin,scripts/native.js}",
    "node-notifier/{package.json,dist,vendor,LICENSE}",
    "growly",
    "is-wsl",
    "is-inside-container",
    "is-docker",
    "audio-cpp-node/{package.json,LICENSE,scripts,prebuilds/" +
      target +
      ".node,dist/index.js,dist/client.js,dist/runtime.js}",
    "@picovoice/*/{package.json,dist,LICENSE}",
    "@picovoice/*/lib/" +
      {
        win32: "windows",
        darwin: "mac",
        linux: process.arch === "arm64" ? "raspberry-pi" : "linux",
      }[process.platform],
    "@echogarden/rnnoise-wasm",
    "@ai-ecoverse/wasm-webrtc-audio-processing",
    "@ozymandiasthegreat/vad/dist/libfvad.wasm",
    "playwright/{index.js,index.mjs,package.json,LICENSE}",
    "playwright-core/{index.js,index.mjs,package.json,LICENSE,browsers.json,lib/*.js,lib/*.wasm,lib/xdg-open,lib/server,lib/entry/oopBrowserDownload.js}",
    "ink/package.json",
    "css-tree/{package.json,data}",
    "mdn-data/css",
    "jsdom/lib/jsdom/browser/default-stylesheet.css",
    "google-gax/build/protos",
    "@grpc/grpc-js/proto",
    "prisma/{package.json,config.js,build/index.js,build/prisma_schema_build_bg.wasm}",
    "@prisma/engines/{package.json,schema-engine-*}",
    "@prisma/config/package.json",
    "@prisma/dev/package.json",
    "jiti",
  ];
  // An install with lifecycle scripts disabled may only have the browser
  // binary in its optional platform package. Avoid shipping both copies.
  if (existsSync(join(modules, "agent-browser/scripts/native.js"))) {
    const { nativeTarget, findNativeBinary } =
      await import("agent-browser/scripts/native.js");
    const browser = nativeTarget();
    const binary =
      browser && findNativeBinary(join(modules, "agent-browser"), browser);
    if (
      binary &&
      !binary.startsWith(join(modules, "agent-browser", "bin") + sep)
    )
      include.push(browser.packageName);
  }
  for (const path of globSync(include, { cwd: modules }))
    copy("node_modules/" + path);
  // Prisma launches its schema engine in a child process. Preserve the
  // package roots resolved by migrate deploy and leave Jiti's loader intact.
  const config = await build({
    ...options,
    format: "cjs",
    entryPoints: ["@prisma/engines", "@prisma/config"].map(
      (p) => "node_modules/" + p + "/dist/index.js",
    ),
    outbase: modules,
    outdir: deps,
    external: ["jiti"],
  });
  const prisma = await build({
    ...options,
    format: "cjs",
    entryPoints: ["node_modules/prisma/build/cli.js"],
    outfile: join(deps, "prisma/build/cli.js"),
    external: [
      "@prisma/config",
      "@prisma/engines",
      "@prisma/dev",
      "../package.json",
      "@prisma/studio-core/ui",
    ],
  });
  const state = await build({
    ...options,
    format: "cjs",
    entryPoints: ["node_modules/@prisma/dev/dist/state.cjs"],
    outfile: join(deps, "@prisma/dev/dist/state.cjs"),
    external: [
      "./runtime-assets-manifest.bun.js",
      "./runtime-assets-manifest.js",
    ],
  });
  writeNotices(dist, [result, config, prisma, state]);
  console.log(
    "Bundled " +
      Object.keys(result.metafile.inputs).length +
      " modules into " +
      Object.keys(result.metafile.outputs).length +
      " ESM files for " +
      target,
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await bundleCli(join(root, "dist-bundles/runtime"));
