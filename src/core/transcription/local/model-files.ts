import { existsSync } from "node:fs";
import { unpack } from "./archive.js";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { cachePath } from "../../utils/paths.js";
import type { Emit } from "../types.js";

import type { CatalogEntry } from "./catalog.js";

export const modelDirectory = (entry: CatalogEntry) =>
  join(cachePath(), "speech", entry.id);
export async function install(
  entry: CatalogEntry,
  emit: Emit,
  signal: AbortSignal,
) {
  const { id: model, sha, size, name } = entry;
  const root = join(cachePath(), "speech"),
    dir = modelDirectory(entry);
  if (existsSync(dir)) return dir;
  await mkdir(root, { recursive: true });
  const temp = await mkdtemp(join(root, "download-"));
  try {
    await unpack(
      {
        name,
        size,
        sha,
        url:
          "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/" +
          model +
          ".tar.bz2",
        files: [
          ...["encoder", "decoder", "joiner"].map(
            (k) => model + "/" + filename(k, entry),
          ),
          model + "/tokens.txt",
        ],
      },
      temp,
      join(temp, "model.tar.bz2"),
      emit,
      signal,
    );
    await rename(join(temp, model), dir).catch((e) => {
      if (!existsSync(dir)) throw e;
    });
    return dir;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
export function filename(component: string, entry: CatalogEntry) {
  return (
    component +
    entry.suffix +
    (entry.quantized && component !== "decoder" ? ".int8" : "") +
    ".onnx"
  );
}
