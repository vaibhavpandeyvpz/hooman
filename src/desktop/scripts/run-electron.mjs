import { spawn } from "node:child_process";
import electron from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const env = { ...process.env, HOOMAN_DESKTOP_NODE: process.execPath };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, [path.join(repoRoot, "src", "desktop")], {
  cwd: repoRoot,
  env,
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
child.on("error", (error) => {
  console.error(`Unable to launch Electron: ${error.message}`);
  process.exit(1);
});
