import { Window } from "node-screenshots";
import { changedRegions, type Patch } from "./regions.js";
import { createHash, randomUUID } from "node:crypto";
import { foreground } from "./window.js";

// Keep native capture away from both the audio and agent event loops.
// Never fall back to capturing a monitor or a rectangle of other windows.
function focused() {
  const win = Window.all().find((w) => w.isFocused());
  if (!win || win.isMinimized() || win.width() * win.height() > 10_000_000)
    return;
  const title = win.title(),
    app = win.appName();
  if (
    !title ||
    !app ||
    !foreground([
      { id: String(win.id()), app_name: app, title, is_focused: true },
    ])
  )
    return;
  const key = createHash("sha256")
    .update(JSON.stringify([win.pid(), win.id(), app, title]))
    .digest("hex");
  return { win, key };
}
process.on("disconnect", () => process.exit());
type Pixels = {
  key: string;
  id: string;
  raw: Buffer;
  bytes: Buffer;
  patch?: Patch;
};
let latest: Pixels | undefined, base: Pixels | undefined;
process.on("message", (request: string) => {
  if (request !== "sample") {
    if (latest?.id === request) base = latest;
    return;
  }
  const at = Date.now();
  try {
    const target = focused();
    if (target) {
      const image = target.win.captureImageSync();
      if (target.key === focused()?.key) {
        const { width, height } = image;
        const key = target.key + ":" + width + "x" + height;
        if (base?.key !== key) base = undefined;
        const raw = image.toRawSync();
        const repeat = latest?.key === key && latest.raw.equals(raw);
        const bytes = repeat ? latest!.bytes : image.toJpegSync();
        const id = repeat ? latest!.id : randomUUID();
        const previous = latest;
        latest = { key, id, raw, bytes };
        if (bytes.length && bytes.length <= 1_048_576) {
          let patch: Patch | undefined;
          if (base && repeat && previous?.patch?.base === base.id)
            patch = previous.patch;
          else if (base) {
            const regions = changedRegions(base.raw, raw, width, height);
            if (regions !== "full") {
              const crops = regions.map((rect) => ({
                rect,
                bytes: image
                  .cropSync(rect.x, rect.y, rect.width, rect.height)
                  .toJpegSync(),
              }));
              if (
                crops.reduce((n, c) => n + c.bytes.length, 0) <
                bytes.length * 0.8
              )
                patch = { base: base.id, width, height, crops };
            }
          }
          latest.patch = patch;
          process.send?.({ at, key, id, bytes, patch, compared: !!base });
          return;
        }
      }
    }
  } catch {
    /* A closed window or OS permission denial invalidates the cache. */
  }
  latest = base = undefined;
  process.send?.(null);
});
