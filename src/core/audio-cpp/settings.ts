// Used in both settings surfaces. Only the runtime touches the filesystem.
import { LOCAL_VOICE_PRESETS } from "../models/local-presets.js";

export const { transcription: starterInput, speech: starterOutput } =
  LOCAL_VOICE_PRESETS["audio-cpp"];
export const devices = ["best", "cpu", "cuda", "metal"] as const;
export const deviceChoices = devices.map(
  (d) => [d, d === "best" ? "Best available" : d.toUpperCase()] as const,
);
export const modelHint =
  "Use owner/repo/path/to/model.gguf, a Hugging Face file URL or an absolute local path.";
export const recognitionDefaults = {
  model: starterInput.id,
  language: starterInput.language,
  chunkSeconds: String(starterInput.chunkSeconds),
  device: "best",
  threads: "4",
};

export function modelName(model: string) {
  return (
    model
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/\.gguf$/i, "") || model
  );
}

function checkRelative(file: string) {
  if (
    !file ||
    /[\\:#?\x00-\x1f]/.test(file) ||
    file
      .split("/")
      .some((p) => !p || p === "." || p === ".." || /[. ]$/.test(p))
  )
    throw Error("Enter a valid file path within the model repository.");
  return file;
}

export function parseAudioModel(model: string) {
  const spec = model.trim();
  if (/^(?:\/|~[\\/]|[a-z]:[\\/]|\\\\)/i.test(spec)) {
    if (/[\\/]$|[\x00-\x1f]/.test(spec)) throw Error(modelHint);
    return { kind: "local" as const, path: spec };
  }
  const url = spec.match(
    /^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/(?:resolve|blob)\/([^/]+)\/([^?#]+)(?:\?download=true)?$/,
  );
  const source = url
    ? url[1] + "@" + url[2] + "/" + decodeURIComponent(url[3]!)
    : spec.replace(/^hf:/, "");
  const parts = source.match(/^([\w.-]+\/[\w.-]+)(?:@([\w.-]+))?\/(.+)$/);
  if (
    !parts ||
    parts[1]!.split("/").some((p) => p === "." || p === "..") ||
    parts[2] === "." ||
    parts[2] === ".."
  )
    throw Error(modelHint);
  return {
    kind: "hub" as const,
    repo: parts[1]!,
    file: checkRelative(parts[3]!),
    revision: parts[2],
  };
}

export function voiceFilePath(pattern: string, voice: string) {
  if (pattern.includes("{voice}") && (!voice || /[\\/]/.test(voice)))
    throw Error("Enter a voice ID for the voice file.");
  return checkRelative(pattern.replaceAll("{voice}", () => voice));
}
export function validateRecognition(options: Record<string, string>) {
  parseAudioModel(options.model ?? "");
  if (!devices.some((d) => d === options.device))
    throw Error("Choose best, cpu, cuda or metal.");
  if (!/^(?:[1-9]|[1-5]\d|6[0-4])$/.test(options.threads ?? ""))
    throw Error("Choose 1–64 CPU threads.");
  if (
    options.chunkSeconds &&
    (!Number.isSafeInteger(Number(options.chunkSeconds)) ||
      Number(options.chunkSeconds) < 1)
  )
    throw Error("Enter a positive whole number of seconds.");
}
