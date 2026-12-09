import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { localPacksLockPath } from "../utils/paths.js";
import {
  PackManifestSchema,
  type PackLockEntry,
  type PackManifest,
  type PacksLockFile,
} from "./schema.js";

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function collectFilesSorted(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        out.push(full);
      }
    }
  };
  if (existsSync(root)) {
    walk(root);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function computeFilesDigest(files: readonly string[], baseDir: string): string {
  const hash = createHash("sha256");
  for (const f of files) {
    hash.update(relative(baseDir, f).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(readFileSync(f));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function validateMcpTemplateHasNoHardcodedSecrets(raw: string): void {
  // Require placeholders (${ENV_VAR}) rather than literal credentials in pack templates.
  if (
    /\b(?:AKIA[0-9A-Z]{16}|sk-ant-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{16,})\b/.test(
      raw,
    )
  ) {
    throw new Error(
      "Pack mcpTemplate contains what looks like a hardcoded credential. Use ${ENV_VAR} placeholders instead.",
    );
  }
}

export function readPacksLock(targetDir: string): PacksLockFile {
  const lockPath = localPacksLockPath(targetDir);
  if (!existsSync(lockPath)) {
    return { version: 1, packs: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as PacksLockFile;
    if (parsed && parsed.version === 1 && parsed.packs) {
      return parsed;
    }
  } catch {
    // ignore corrupt lockfile
  }
  return { version: 1, packs: {} };
}

function writePacksLock(targetDir: string, lock: PacksLockFile): void {
  const lockPath = localPacksLockPath(targetDir);
  mkdirSync(dirname(lockPath), { recursive: true });
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
}

function isRemoteGitSource(source: string): boolean {
  return /^(?:https?:\/\/|git@|ssh:\/\/)/.test(source.trim());
}

/**
 * Installs an auditable, versioned Organization/Starter Pack (`hooman-pack.json`)
 * from a local directory or git URL into `<targetDir>/.hooman/` and records its
 * SHA-256 digest in `.hooman/packs.lock.json`.
 */
export function installPack(source: string, targetDir: string): PackLockEntry {
  const resolvedTarget = resolve(targetDir);
  let packRoot = source;
  let tempClone: string | null = null;

  if (isRemoteGitSource(source)) {
    tempClone = join(tmpdir(), `hooman-pack-${Date.now().toString(36)}`);
    execFileSync("git", ["clone", "--depth", "1", source.trim(), tempClone], {
      stdio: "pipe",
    });
    packRoot = tempClone;
  } else {
    packRoot = resolve(source);
  }

  try {
    const manifestPath = join(packRoot, "hooman-pack.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`Missing hooman-pack.json in "${source}".`);
    }
    const manifest: PackManifest = PackManifestSchema.parse(
      JSON.parse(readFileSync(manifestPath, "utf8")),
    );

    const hoomanDir = join(resolvedTarget, ".hooman");
    mkdirSync(hoomanDir, { recursive: true });

    const installedFiles: string[] = [];

    const copyDirAsset = (srcRel: string | undefined, destSubdir: string) => {
      if (!srcRel) {
        return;
      }
      const srcDir = join(packRoot, srcRel);
      if (!existsSync(srcDir)) {
        return;
      }
      const destDir = join(hoomanDir, destSubdir);
      mkdirSync(destDir, { recursive: true });
      cpSync(srcDir, destDir, { recursive: true });
      for (const file of collectFilesSorted(destDir)) {
        installedFiles.push(
          relative(resolvedTarget, file).replaceAll("\\", "/"),
        );
      }
    };

    const copyFileAsset = (
      srcRel: string | undefined,
      destName: string,
      validate?: (raw: string) => void,
    ) => {
      if (!srcRel) {
        return;
      }
      const srcFile = join(packRoot, srcRel);
      if (!existsSync(srcFile)) {
        return;
      }
      const raw = readFileSync(srcFile, "utf8");
      validate?.(raw);
      const destFile = join(hoomanDir, destName);
      mkdirSync(dirname(destFile), { recursive: true });
      writeFileSync(destFile, raw, "utf8");
      installedFiles.push(
        relative(resolvedTarget, destFile).replaceAll("\\", "/"),
      );
    };

    copyDirAsset(manifest.skillsDir, "skills");
    copyDirAsset(manifest.agentsDir, "agents");
    copyDirAsset(manifest.workflowsDir, "workflows");
    copyDirAsset(manifest.profilesDir, "profiles");
    copyFileAsset(manifest.policyFile, "policy.json");
    copyFileAsset(manifest.hooksFile, "hooks.json");
    copyFileAsset(manifest.workspaceTemplate, "workspace.json");
    copyFileAsset(
      manifest.mcpTemplate,
      "mcp.template.json",
      validateMcpTemplateHasNoHardcodedSecrets,
    );

    const uniqueInstalled = [...new Set(installedFiles)].sort((a, b) =>
      a.localeCompare(b),
    );
    const absoluteFiles = uniqueInstalled.map((rel) =>
      join(resolvedTarget, rel),
    );
    const digest =
      absoluteFiles.length > 0
        ? computeFilesDigest(absoluteFiles, resolvedTarget)
        : sha256Buffer(readFileSync(manifestPath));

    const entry: PackLockEntry = {
      name: manifest.name,
      version: manifest.version,
      source,
      digest,
      installedFiles: uniqueInstalled,
      installedAt: new Date().toISOString(),
    };

    const lock = readPacksLock(resolvedTarget);
    lock.packs[manifest.name] = entry;
    writePacksLock(resolvedTarget, lock);
    return entry;
  } finally {
    if (tempClone && existsSync(tempClone)) {
      rmSync(tempClone, { recursive: true, force: true });
    }
  }
}

export function listInstalledPacks(targetDir: string): PackLockEntry[] {
  const lock = readPacksLock(resolve(targetDir));
  return Object.values(lock.packs);
}

export type PackVerifyResult = {
  name: string;
  ok: boolean;
  reason?: string;
};

export function verifyInstalledPacks(targetDir: string): PackVerifyResult[] {
  const resolved = resolve(targetDir);
  const lock = readPacksLock(resolved);
  const results: PackVerifyResult[] = [];

  for (const entry of Object.values(lock.packs)) {
    const abs = entry.installedFiles.map((rel) => join(resolved, rel));
    const missing = abs.filter((f) => !existsSync(f));
    if (missing.length > 0) {
      results.push({
        name: entry.name,
        ok: false,
        reason: `Missing ${missing.length} file(s)`,
      });
      continue;
    }
    if (entry.installedFiles.length > 0) {
      const actual = computeFilesDigest(abs, resolved);
      if (actual !== entry.digest) {
        results.push({
          name: entry.name,
          ok: false,
          reason: "Checksum mismatch (modified locally)",
        });
        continue;
      }
    }
    results.push({ name: entry.name, ok: true });
  }

  return results;
}
