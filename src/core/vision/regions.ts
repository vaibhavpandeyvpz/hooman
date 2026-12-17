// Compare raw RGBA rows in 64-pixel chunks before lossy encoding. Separate
// widely spaced edits (e.g. text and a status bar) without dropping either.
export type Region = { x: number; y: number; width: number; height: number };
export function changedRegions(
  previous: Buffer,
  current: Buffer,
  width: number,
  height: number,
): Region[] | "full" {
  if (
    previous.length !== width * height * 4 ||
    previous.length !== current.length
  )
    return "full";
  if (previous.equals(current)) return [];
  type Band = {
    left: number;
    top: number;
    right: number;
    bottom: number;
    count: number;
  };
  const bands: Band[] = [];
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    if (
      previous.compare(current, row, row + width * 4, row, row + width * 4) ===
      0
    )
      continue;
    for (let x = 0; x < width; x += 64) {
      const start = row + x * 4,
        end = Math.min(row + width * 4, start + 256);
      if (previous.compare(current, start, end, start, end) === 0) continue;
      for (let i = start; i < end; i += 4) {
        if (
          Math.max(
            Math.abs(previous[i]! - current[i]!),
            Math.abs(previous[i + 1]! - current[i + 1]!),
            Math.abs(previous[i + 2]! - current[i + 2]!),
          ) < 6
        )
          continue;
        const px = (i - row) / 4;
        let band = bands.at(-1);
        if (!band || y - band.bottom > 160) {
          if (bands.length === 2) return "full";
          band = { left: px, right: px, top: y, bottom: y, count: 0 };
          bands.push(band);
        }
        band.left = Math.min(band.left, px);
        band.right = Math.max(band.right, px);
        band.bottom = y;
        band.count++;
        if ((band.right - band.left) * (y - band.top) > width * height * 0.4)
          return "full";
      }
    }
  }
  const rects: Region[] = [];
  for (const { left, top, right, bottom, count } of bands) {
    // A single blinking caret. Never discard a wider edit or punctuation.
    if (
      right - left <= 1 &&
      bottom - top >= 10 &&
      bottom - top <= 40 &&
      count === (right - left + 1) * (bottom - top + 1)
    )
      continue;
    const x = Math.max(0, left - 112),
      y = Math.max(0, top - 80);
    rects.push({
      x,
      y,
      width: Math.min(width, right + 113) - x,
      height: Math.min(height, bottom + 81) - y,
    });
  }
  return rects.reduce((n, r) => n + r.width * r.height, 0) <
    width * height * 0.4
    ? rects
    : "full";
}
export type Patch = {
  base: string;
  crops: { rect: Region; bytes: Buffer }[];
  width: number;
  height: number;
};
