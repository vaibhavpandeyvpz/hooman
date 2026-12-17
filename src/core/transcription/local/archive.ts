import { windowsSystemPath } from "../../utils/paths.js";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Emit } from "../types.js";

export async function unpack(
  asset: {
    name: string;
    url: string;
    sha: string;
    size: number;
    files: string[];
  },
  dest: string,
  file: string,
  emit: Emit,
  signal: AbortSignal,
  strip = 0,
) {
  const { name, url, size, sha, files } = asset;
  emit(
    "status",
    "Downloading " + name + " · " + Math.round(size / 1e6) + " MB",
  );
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body)
    throw Error("Speech package download failed.");
  const hash = createHash("sha256");
  let total = 0,
    last = 0;
  await pipeline(
    response.body,
    async function* (chunks) {
      for await (const chunk of chunks) {
        total += chunk.length;
        if (total > size) throw Error("Unexpected speech package size.");
        hash.update(chunk);
        if (total - last > 4e6) {
          last = total;
          emit(
            "status",
            "Downloading " +
              name +
              " · " +
              Math.round((total * 100) / size) +
              "%",
          );
        }
        yield chunk;
      }
    },
    createWriteStream(file),
    { signal },
  );
  if (total !== size || hash.digest("hex") !== sha)
    throw Error("Speech package checksum mismatch.");
  emit("status", "Unpacking " + name + "…");
  const tar =
    process.platform === "win32"
      ? windowsSystemPath("tar.exe")
      : "/usr/bin/tar";

  if (process.platform === "linux" && url.endsWith(".whl")) {
    await promisify(execFile)(
      "/usr/bin/unzip",
      ["-jq", file, ...files, "-d", dest],
      { signal },
    );
    return;
  }
  await promisify(execFile)(
    tar,
    [
      "-xf",
      file,
      "-C",
      dest,
      ...(strip ? ["--strip-components", String(strip)] : []),
      ...files,
    ],
    { signal, windowsHide: true },
  );
}
