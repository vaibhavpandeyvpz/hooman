import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const VERSION = "26.5";
const URL = `https://github.com/vjeantet/alerter/releases/download/v${VERSION}/alerter-${VERSION}.zip`;
const ZIP_SHA256 =
  "11f63cddc9bb3f8554ed9b762632a120cfa7bee05e3c09d65734823e09d24f10";
const BINARY_SHA256 =
  "76030771f0b09f8ac74f28ea830bdae81a366a3bf5bf259b3bc311a864553d6c";

function matches(bytes: Buffer, expected: string) {
  return createHash("sha256").update(bytes).digest("hex") === expected;
}

export async function resolveAlerter(cache: string) {
  const dir = join(cache, `alerter-${VERSION}`);
  const executable = join(dir, "alerter");
  try {
    if (matches(await readFile(executable), BINARY_SHA256)) return executable;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(dir, "download-"));
  try {
    const archive = join(temp, "alerter.zip");
    await run(
      "/usr/bin/curl",
      [
        "--disable",
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--max-redirs",
        "3",
        "--max-time",
        "4",
        "--max-filesize",
        "1000000",
        "--output",
        archive,
        URL,
      ],
      { timeout: 5000 },
    );
    if (!matches(await readFile(archive), ZIP_SHA256))
      throw new Error("Alerter archive checksum mismatch");
    const { stdout: bytes } = await run(
      "/usr/bin/unzip",
      ["-p", archive, "alerter"],
      { encoding: "buffer", maxBuffer: 2_000_000, timeout: 2000 },
    );
    if (!matches(bytes, BINARY_SHA256))
      throw new Error("Alerter executable checksum mismatch");
    const staged = join(temp, "alerter");
    await writeFile(staged, bytes, { mode: 0o700, flag: "wx" });
    await run(
      "/usr/bin/codesign",
      [
        "--verify",
        "--strict",
        "--check-notarization",
        "-R",
        '=anchor apple generic and certificate leaf[subject.OU] = "NQLLJK2GK3"',
        staged,
      ],
      { timeout: 4000 },
    );
    await rename(staged, executable);
    return executable;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export function alerterActivationArgs(
  output: string,
  target: string,
  action: string,
) {
  const result = JSON.parse(output);
  if (
    result?.activationType !== "contentsClicked" &&
    !(
      result?.activationType === "actionClicked" &&
      result.activationValue === action
    )
  )
    return;
  if (isAbsolute(target) && target.toLowerCase().endsWith(".app"))
    return ["-a", target];
  if (/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(target)) return ["-b", target];
}

type Alert = { message: string; action: string; icon: string };

export function alerterAlertArgs({ message, action, icon }: Alert) {
  return [
    "--title",
    "Hooman",
    "--message",
    message,
    "--app-icon",
    icon,
    "--actions",
    action,
    "--timeout",
    "120",
    "--json",
  ];
}

export async function notifyWithAlerter(
  cache: string,
  alert: Alert,
  target: string,
) {
  const executable = await resolveAlerter(cache);
  let stdout: string;
  try {
    ({ stdout } = await run(executable, alerterAlertArgs(alert), {
      timeout: 125_000,
    }));
  } catch (error) {
    // A hung, already-started alert must not generate a second notification.
    if ((error as { killed?: boolean }).killed) return;
    throw error;
  }
  // Delivery already succeeded; never show a duplicate because activation failed.
  try {
    const args = alerterActivationArgs(stdout, target, alert.action);
    if (args) await run("/usr/bin/open", args, { timeout: 5000 });
  } catch {}
}
