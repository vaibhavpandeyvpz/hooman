// Shared by Ink, VS Code and the isolated decoder. Only these exact release
// archives are downloadable. modelDir always denotes user-supplied files.
export const catalog = [
  {
    id: "sherpa-onnx-streaming-zipformer-en-2023-06-26",
    name: "Zipformer English",
    language: "en",
    size: 310414022,
    sha: "639e25b578e9e997131402199419c13a941f8e4e198e2da1ce57dbf5cf401282",
    suffix: "-epoch-99-avg-1-chunk-16-left-128.int8",
  },
  {
    id: "sherpa-onnx-streaming-zipformer-en-20M-2023-02-17",
    name: "Zipformer English 20M",
    prefixSamples: 6400,
    language: "en",
    size: 127887156,
    sha: "9c559283e8498d3fe95913c79ca1cb454bb26281ac2b102b41306c7d752765d9",
    suffix: "-epoch-99-avg-1",
  },
  {
    id: "sherpa-onnx-streaming-zipformer-ar_en_id_ja_ru_th_vi_zh-2025-02-10",
    name: "Zipformer Multilingual",
    language: "multi",
    size: 259067783,
    sha: "b2365f521a4e68cef277d37add05e05688e087ebfd93435d53740125a96b24b0",
    suffix: "-epoch-75-avg-11-chunk-16-left-128",
    quantized: true,
  },
];
export type CatalogEntry = (typeof catalog)[number];
export const languages = [
  ["en", "English"],
  ["multi", "Multilingual (ar, en, id, ja, ru, th, vi, zh)"],
] as const;
export const devices = [
  ["cpu", "CPU"],
  ["auto", "Auto (installed CUDA or CPU)"],
  ["cuda", "NVIDIA CUDA (Windows/Linux x64, ~2 GB on first use)"],
] as const;
export const defaultLocalModel = catalog.find((m) => m.language === "multi")!;
export const localDefaults = {
  model: defaultLocalModel.id,
  language: defaultLocalModel.language,
  device: "cpu",
  threads: "2",
  modelDir: "",
};

export function localModel(options: Record<string, string>) {
  if (
    options.device !== undefined &&
    !devices.some(([value]) => value === options.device)
  )
    throw Error("Choose cpu, auto or cuda for local transcription.");
  if (
    options.threads !== undefined &&
    !/^([1-9]|[1-5][0-9]|6[0-4])$/.test(options.threads)
  )
    throw Error("Local transcription threads must be an integer from 1 to 64.");
  if (options.modelDir) {
    if (options.model && options.model !== "custom")
      throw Error("Select Custom to use a local model folder.");
    return;
  }
  if (options.model === "custom") throw Error("Choose a local model folder.");
  const model = catalog.find((m) =>
    options.model
      ? m.id === options.model
      : m.language === (options.language || localDefaults.language),
  );
  if (!model) throw Error("Choose a supported local model or language.");
  if (options.language && options.language !== model.language)
    throw Error("Choose a language matching the local model.");
  return model;
}
export function localChoices(
  key: string,
): readonly (readonly [string, string])[] {
  switch (key) {
    case "device":
      return devices;
    case "language":
      return languages;
    case "model":
      return [
        ...catalog.map(
          (m) =>
            [m.id, m.name + " (" + Math.round(m.size / 1e6) + " MB)"] as const,
        ),
        ["custom", "Custom folder"],
      ];
    default:
      return [];
  }
}
export function selectLocal(
  options: Record<string, string>,
  key: string,
  value: string,
) {
  const next = { ...options, [key]: value };
  if (key === "language" || key === "model") {
    if (value === "custom") {
      delete next.language;
      return next;
    }
    if (
      key === "language" &&
      catalog.some((m) => m.id === options.model && m.language === value)
    )
      return next;
    const entry = localModel({ [key]: value })!;
    next.language = entry.language;
    next.model = entry.id;
    next.modelDir = "";
  }
  return next;
}
