import { deleteMlxSnapshot } from "../models/mlx/snapshots.js";
import { deleteSessionKv } from "../models/llama-cpp/kv-cache.js";
import { randomUUID } from "node:crypto";
import { offloadedContentPath } from "../utils/paths.js";
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { TITLE_STATE_KEY } from "../state/session-title.js";
import { basename, join } from "node:path";
import type {
  Snapshot,
  SnapshotLocation,
  SnapshotManifest,
  SnapshotStorage,
} from "@strands-agents/sdk";

export function latestSnapshotPath(baseDir: string, sessionId: string): string {
  return join(baseDir, sessionId, "snapshot_latest.json");
}

/**
 * Snapshot storage with a flat per-session layout:
 * `<baseDir>/<sessionId>/snapshot_latest.json`.
 */
export class FlatFileStorage implements SnapshotStorage {
  constructor(
    private readonly baseDir: string,
    private readonly archiveDir?: string,
  ) {}

  async saveSnapshot(params: {
    location: SnapshotLocation;
    snapshotId: string;
    isLatest: boolean;
    snapshot: Snapshot;
  }): Promise<void> {
    const path = this.snapshotPath(params.location, params.snapshotId);
    await mkdir(join(this.sessionDir(params.location.sessionId)), {
      recursive: true,
    });
    // Publish only complete snapshots, including when the process is killed mid-save.
    const tempPath = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(
        tempPath,
        JSON.stringify(params.snapshot, null, 2),
        "utf8",
      );
      await rename(tempPath, path);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async loadSnapshot(params: {
    location: SnapshotLocation;
    snapshotId?: string;
  }): Promise<Snapshot | null> {
    const path = this.snapshotPath(params.location, params.snapshotId);
    try {
      const raw = await readFile(path, "utf8");
      return JSON.parse(raw) as Snapshot;
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return null;
      }
      throw error;
    }
  }

  async listSnapshotIds(): Promise<string[]> {
    // Flat storage only tracks one mutable snapshot.
    return [];
  }

  async cloneLatestSnapshot(params: {
    sourceSessionId: string;
    targetSessionId: string;
    sourceTitle?: string | null;
    targetStorage?: FlatFileStorage;
  }): Promise<boolean> {
    const target = params.targetStorage ?? this;
    if (
      ![params.sourceSessionId, params.targetSessionId].every((id) =>
        /^[a-z0-9_-]+$/.test(id),
      ) ||
      params.sourceSessionId === params.targetSessionId
    )
      throw new Error("Expected distinct valid session ids for fork");
    const source = await this.loadSnapshot({
      location: {
        sessionId: params.sourceSessionId,
        scope: "agent",
        scopeId: "default",
      },
    });
    if (!source) {
      return false;
    }
    const clone = structuredClone(source) as Snapshot;
    const data =
      clone.data && typeof clone.data === "object" && !Array.isArray(clone.data)
        ? (clone.data as Record<string, unknown>)
        : null;
    const state =
      data?.state &&
      typeof data.state === "object" &&
      !Array.isArray(data.state)
        ? (data.state as Record<string, unknown>)
        : null;
    if (state) {
      state.sessionId = params.targetSessionId;
      if (
        params.sourceTitle !== undefined &&
        params.sourceTitle !== null &&
        String(params.sourceTitle).trim().length > 0
      ) {
        state[TITLE_STATE_KEY] = params.sourceTitle;
      }
    }
    clone.createdAt = new Date().toISOString();
    // Durable snapshots contain only an external archive marker. Copy the
    // entire namespace (including nested summary refs) before publishing it.
    const archive = data?.archive ?? data?.stash;
    if (
      Array.isArray(data?.messages) &&
      data.messages.length &&
      archive &&
      typeof archive === "object" &&
      "location" in archive &&
      archive.location === "external"
    ) {
      const sourceRoot = join(
        this.archiveDir ?? offloadedContentPath(),
        "context",
        params.sourceSessionId,
      );
      const targetRoot = join(
        target.archiveDir ?? offloadedContentPath(),
        "context",
        params.targetSessionId,
      );
      await cp(sourceRoot, targetRoot, {
        recursive: true,
        force: false,
        errorOnExist: true,
        filter: (path) => !basename(path).includes(".__strands_tmp_"),
      });
    }
    await target.saveSnapshot({
      location: {
        sessionId: params.targetSessionId,
        scope: "agent",
        scopeId: "default",
      },
      snapshotId: "latest",
      isLatest: true,
      snapshot: clone,
    });
    return true;
  }

  async deleteSession(params: { sessionId: string }): Promise<void> {
    await Promise.all([
      deleteSessionKv(this.baseDir, params.sessionId),
      deleteMlxSnapshot(this.baseDir, params.sessionId),
    ]);
    await rm(this.sessionDir(params.sessionId), {
      recursive: true,
      force: true,
    });
  }

  async loadManifest(): Promise<SnapshotManifest> {
    return {
      schemaVersion: "1.0",
      updatedAt: new Date().toISOString(),
    };
  }

  async saveManifest(): Promise<void> {
    // No-op: flat storage doesn't persist manifest metadata.
  }

  private sessionDir(sessionId: string): string {
    return join(this.baseDir, sessionId);
  }

  private snapshotPath(
    location: SnapshotLocation,
    snapshotId?: string,
  ): string {
    if (snapshotId && snapshotId !== "latest") {
      return join(
        this.sessionDir(location.sessionId),
        `snapshot_${snapshotId}.json`,
      );
    }
    return latestSnapshotPath(this.baseDir, location.sessionId);
  }
}
