import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { cachePath, windowsSystemPath } from "../../utils/paths.js";

export const cudaTarget =
  process.arch !== "x64"
    ? undefined
    : process.platform === "win32"
      ? "win-x64"
      : process.platform === "linux"
        ? "linux-x64"
        : undefined;

export function cudaDirectory() {
  if (!cudaTarget) throw Error("CUDA speech requires Windows or Linux x64.");
  return join(cachePath(), "speech", "cuda-" + cudaTarget + "-2.0.4");
}

// The loader reads its search path at process startup. Keep it private to audio.
export function configureCudaEnv(env: NodeJS.ProcessEnv) {
  if (!cudaTarget) return;
  const key =
    process.platform === "linux"
      ? "LD_LIBRARY_PATH"
      : (Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH");
  env[key] = [cudaDirectory(), env[key]].filter(Boolean).join(delimiter);
}
export function resolveDevice(request = "cpu") {
  if (request === "cpu") return "cpu";
  if (
    cudaTarget &&
    (request === "cuda" ||
      existsSync(join(cudaDirectory(), "streaming-asr.js")))
  ) {
    try {
      const smi =
        process.platform === "linux"
          ? "/usr/bin/nvidia-smi"
          : windowsSystemPath("nvidia-smi.exe");
      const result = execFileSync(
        smi,
        ["--query-gpu=name", "--format=csv,noheader"],
        { timeout: 4000, windowsHide: true, encoding: "utf8" },
      );
      if (result.trim() && !result.includes("No devices were found"))
        return "cuda";
    } catch {
      /* No usable driver. */
    }
  }
  if (request === "auto") return "cpu";
  throw Error(
    "CUDA transcription requires Windows or Linux x64 and a compatible NVIDIA driver. Choose CPU on this device.",
  );
}
