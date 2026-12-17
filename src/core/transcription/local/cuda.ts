import { createRequire } from "node:module";
import {
  copyFile,
  mkdir,
  mkdtemp,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { unpack } from "./archive.js";
import { cudaDirectory, cudaTarget } from "./device.js";
import { windowsPackages, linuxPackages } from "./cuda-packages.js";
import type { Emit } from "../types.js";

// Only explicit CUDA selection may install the optional runtime.
export async function installCuda(emit: Emit, signal: AbortSignal) {
  const dest = cudaDirectory(),
    root = dirname(dest);
  if (existsSync(join(dest, "streaming-asr.js"))) return;
  if (process.platform === "linux" && !existsSync("/usr/bin/unzip"))
    throw Error("Install unzip before using CUDA transcription on Linux.");
  const require = createRequire(import.meta.url);
  const binding = require.resolve("sherpa-onnx-node/package.json");
  const native = createRequire(binding).resolve(
    "sherpa-onnx-" + cudaTarget + "/package.json",
  );
  if ([binding, native].some((f) => require(f).version !== "2.0.4"))
    throw Error("CUDA requires matching Sherpa-ONNX 2.0.4 bindings.");
  await mkdir(root, { recursive: true });
  const temp = await mkdtemp(join(root, "cuda-install-")),
    stage = join(temp, "runtime");
  try {
    await mkdir(stage);
    for (const asset of process.platform === "linux"
      ? linuxPackages
      : windowsPackages) {
      const archive = join(temp, "package");
      await unpack(
        asset,
        stage,
        archive,
        emit,
        signal,
        asset.files[0]!.split("/").length - 1,
      );
      await rm(archive);
    }
    await copyFile(
      join(dirname(binding), "streaming-asr.js"),
      join(stage, "streaming-asr.js"),
    );
    await copyFile(
      join(dirname(native), "sherpa-onnx.node"),
      join(stage, "sherpa-onnx.node"),
    );
    await writeFile(
      join(stage, "addon.js"),
      "module.exports = require('./sherpa-onnx.node');",
    );
    await writeFile(join(stage, "package.json"), '{"type":"commonjs"}');
    signal.throwIfAborted();
    await rename(stage, dest).catch((e) => {
      if (!existsSync(join(dest, "streaming-asr.js"))) throw e;
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
