import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { binPath } from "../../utils/paths.js";

// node-llama-cpp probes PATH before loading its native binding. CUDA 13
// toolkits can put the 64-bit DLLs one directory below the bin it probes.
export function addWindowsCudaRuntime(
  env: NodeJS.ProcessEnv = process.env,
  localDir = join(binPath(), "cuda"),
): void {
  const dirs = env.CUDA_PATH
    ? [join(env.CUDA_PATH, "bin", "x64"), join(env.CUDA_PATH, "bin"), localDir]
    : [localDir];
  const dlls = ["cudart64_13.dll", "cublas64_13.dll", "cublasLt64_13.dll"];
  for (const dir of dirs) {
    if (!isAbsolute(dir) || dir.includes(delimiter)) continue;
    if (!dlls.every((dll) => existsSync(join(dir, dll)))) continue;
    // Preserve existing PATH precedence and never change the system PATH.
    const paths = env.PATH?.split(delimiter) ?? [];
    if (!paths.some((path) => path.toLowerCase() === dir.toLowerCase())) {
      env.PATH = env.PATH ? env.PATH + delimiter + dir : dir;
    }
    return;
  }
}
