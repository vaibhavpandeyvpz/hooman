import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { homedir } from "node:os";
import { modelInfo } from "@huggingface/hub";
import { parseAudioModel, voiceFilePath } from "./settings.js";
import { execFile } from "node:child_process";
import { basename, dirname, isAbsolute, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { cachePath } from "../utils/paths.js";
import { downloadFileWithProgress } from "../utils/hub-download.js";

// Pin the selected files to the same snapshot so a voice embedding stays
// beside its model. Remember the revision for offline restarts.
async function resolveRevision(
  source: Extract<ReturnType<typeof parseAudioModel>, { kind: "hub" }>,
  signal: AbortSignal,
) {
  const { repo, revision, file } = source;
  if (revision && /^[a-f0-9]{40}$/.test(revision)) return { sha: revision };
  const dir = join(cachePath(), "audio-cpp");
  const ref = join(
    dir,
    createHash("sha256")
      .update(JSON.stringify([repo, revision, file]))
      .digest("hex"),
  );
  const cached = await readFile(ref, "utf8").catch(() => "");
  if (/^[a-f0-9]{40}$/.test(cached)) return { sha: cached };
  const { sha } = await modelInfo({
    name: repo,
    revision,
    additionalFields: ["sha"],
    accessToken: process.env.HF_TOKEN,
    fetch: (url, init) => fetch(url, { ...init, signal }),
  });
  if (!sha || !/^[a-f0-9]{40}$/.test(sha))
    throw Error("Could not resolve the Hugging Face revision of " + repo);
  await mkdir(dir, { recursive: true });
  return { sha, ref };
}

export async function prepareAudioModel(
  model: string,
  device: string,
  signal: AbortSignal,
  status: (text: string) => void,
  voice?: { voice: string; voiceFile?: string },
) {
  const source = parseAudioModel(model);
  const companion = voice?.voiceFile
    ? voiceFilePath(voice.voiceFile, voice.voice)
    : undefined;
  signal.throwIfAborted();
  if (!process.env.AUDIOCPP_LIBRARY) {
    status("Preparing audio.cpp runtime…");
    // Use the installed binding's pinned, checksum-verified setup command.
    const setup = fileURLToPath(
      new URL("../scripts/setup.mjs", import.meta.resolve("audio-cpp-node")),
    );
    await promisify(execFile)(
      process.execPath,
      [setup, "setup", ...(device === "cuda" ? ["cuda"] : [])],
      { signal, windowsHide: true },
    );
  }
  let path: string;
  if (source.kind === "local") {
    path = /^~[\\/]/.test(source.path)
      ? join(homedir(), source.path.slice(2))
      : source.path;
    if (!isAbsolute(path))
      throw Error("Expected an absolute local model path.");
    await access(path);
    if (companion) await access(join(dirname(path), companion));
  } else {
    status("Preparing " + posix.basename(source.file) + "…");
    const { sha, ref } = await resolveRevision(source, signal);
    const download = (filePath: string, index: number) =>
      downloadFileWithProgress({
        repo: source.repo,
        revision: sha,
        filePath,
        cacheDir: join(cachePath(), "huggingface"),
        credentials: process.env.HF_TOKEN
          ? { accessToken: process.env.HF_TOKEN }
          : {},
        model,
        source: "voice",
        shard: companion ? { index, total: 2 } : undefined,
        signal,
      });
    path = await download(source.file, 1);
    if (companion)
      await download(posix.join(posix.dirname(source.file), companion), 2);
    if (ref) await writeFile(ref, sha);
  }
  signal.throwIfAborted();
  status("Loading " + basename(path) + "…");
  return path;
}
