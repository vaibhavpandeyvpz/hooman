/**
 * Copy bundled runtime assets next to compiled output under dist/.
 * Run after emitting JS so fileURLToPath-relative markdown lookups still work.
 */
import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const scriptDir = dirname(scriptPath);
const root = join(scriptDir, "..");

const assets = [
  ...["schema.prisma", "prisma.config.mjs", "migrations"].map((file) => ({
    label: "Prisma " + file,
    src: join(root, "src/core/database/prisma", file),
    dest: join("core/database/prisma", file),
  })),
  {
    label: "notification icon",
    src: join(root, "src/vscode/media/icon.png"),
    dest: "core/notifications/icon.png",
  },
  {
    label: "static prompts",
    src: join(root, "src/core/prompts/static"),
    dest: "core/prompts/static",
  },
  {
    label: "harness prompts",
    src: join(root, "src/core/prompts/harness"),
    dest: "core/prompts/harness",
  },
  {
    label: "session mode prompts",
    src: join(root, "src/core/prompts/modes"),
    dest: "core/prompts/modes",
  },
  {
    label: "agent prompts",
    src: join(root, "src/core/prompts/agents"),
    dest: "core/prompts/agents",
  },
  {
    label: "built-in skills",
    src: join(root, "src/core/skills/built-in"),
    dest: "core/skills/built-in",
  },
  {
    label: "figma slides seed",
    src: join(root, "src/core/utils/seeds"),
    dest: "core/utils/seeds",
  },
];

export async function copyBundledAssets(output) {
  for (const asset of assets) {
    const destination = join(output, asset.dest);
    await mkdir(dirname(destination), { recursive: true });
    await cp(asset.src, destination, { recursive: true });
    if (process.argv[1] === scriptPath)
      console.log(`Copied ${asset.label}: ${asset.src} -> ${destination}`);
  }
}
if (process.argv[1] === scriptPath) await copyBundledAssets(join(root, "dist"));
