/**
 * On-disk layout of checkpoint runs: `<project state dir>/checkpoints/<runId>/`
 * holding `manifest.json`, copied snapshots, and `trash/` (relocated pre-images).
 *
 * Runs recorded before the store moved out of the project sit in the project's
 * `.mokun/checkpoints/`. They are read, rewound and pruned in place (moving a
 * store of full-tree pre-images could copy gigabytes across volumes on open);
 * new runs are written only to the new location, and the legacy folder is
 * removed once its last run is pruned.
 *
 * A run is kept while it has content: at least one entry OR an
 * uncheckpointed-mutation marker (`shellRan`) — a git checkout or shell run
 * that touched no checkpointed file must still warn on rewind.
 */

import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import type { CheckpointFileEntry } from "./checkpoint-entry.js";
import type { CheckpointManifest, CheckpointRunInfo } from "./checkpoint-types.js";
import {
  CHECKPOINT_STATE_ENTRY,
  ensureProjectStateDir,
  projectStatePath
} from "../project-state/project-state-dir.js";
import { LEGACY_CHECKPOINT_STORE_SEGMENTS } from "../utils/path-identity.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * A run whose manifest changed this recently may belong to a conversation that
 * is still working in the same workspace; only the owner's own cap removes it.
 * @provenance design
 */
export const RUN_PRUNE_GRACE_MS = 60 * 60 * 1000;

const RUN_DIR_PREFIX = "run-";

export function runHasContent(manifest: CheckpointManifest): boolean {
  return manifest.files.length > 0 || manifest.shellRan === true;
}

/** A run stays stored while it has content, or a change that was taken back and can be put back. */
export function runIsKept(manifest: CheckpointManifest): boolean {
  return (
    runHasContent(manifest) || (manifest.undone?.length ?? 0) > 0 || manifest.rewound !== undefined
  );
}

export class CheckpointRunStore {
  private nameSeq = 0;

  constructor(
    readonly checkpointsDir: string,
    /** Where runs of an older Mokun were stored inside the project; read and pruned, never written. */
    readonly legacyDir?: string,
    /** Runs before a manifest is written, so the project's state folder can name itself. */
    private readonly beforeWrite?: () => void
  ) {}

  /** The run's folder: where it already lives, else the new location. */
  runDir(runId: string): string {
    const current = path.join(this.checkpointsDir, runId);
    if (!this.legacyDir || existsSync(current)) return current;
    const legacy = path.join(this.legacyDir, runId);
    return existsSync(legacy) ? legacy : current;
  }

  /** Names of the run folders in both locations (a run id lives in one of them). */
  private runNames(): string[] {
    const names = new Set<string>();
    for (const dir of [this.checkpointsDir, ...(this.legacyDir ? [this.legacyDir] : [])]) {
      try {
        for (const name of readdirSync(dir)) names.add(name);
      } catch (error) {
        noteSuppressedError("checkpoint-run-store.runNames", error, "probe");
      }
    }
    return [...names];
  }

  private dropEmptyLegacyDir(): void {
    if (!this.legacyDir) return;
    try {
      rmdirSync(this.legacyDir);
    } catch (error) {
      noteSuppressedError("checkpoint-run-store.dropEmptyLegacyDir", error, "probe");
    }
  }

  /** Never reused within a run dir (entries can be pruned, so counts repeat). */
  uniqueName(entryPath: string): string {
    const nonce = Math.random().toString(36).slice(2, 6);
    return `${++this.nameSeq}-${Date.now().toString(36)}${nonce}-${path.basename(entryPath)}`;
  }

  write(manifest: CheckpointManifest): void {
    this.beforeWrite?.();
    writeFileAtomic(
      path.join(this.runDir(manifest.runId), "manifest.json"),
      JSON.stringify(manifest, null, 2)
    );
  }

  /** When the run last changed, ms since the epoch; -Infinity when it cannot be told. */
  lastChangedAt(runId: string): number {
    const now = Date.now();
    return now - this.idleMs(runId, now);
  }

  /** Milliseconds since the run last changed; Infinity when it cannot be told. */
  private idleMs(runId: string, now: number): number {
    const runDir = this.runDir(runId);
    for (const target of [path.join(runDir, "manifest.json"), runDir]) {
      try {
        return now - statSync(target).mtimeMs;
      } catch (error) {
        noteSuppressedError("checkpoint-run-store.idleMs", error, "probe");
      }
    }
    return Number.POSITIVE_INFINITY;
  }

  read(runId: string): CheckpointManifest | null {
    try {
      const raw = readFileSync(path.join(this.runDir(runId), "manifest.json"), "utf8");
      return JSON.parse(raw) as CheckpointManifest;
    } catch (error) {
      noteSuppressedError("checkpoint-run-store.read", error, "probe");
      return null;
    }
  }

  remove(runId: string): void {
    try {
      rmSync(this.runDir(runId), { recursive: true, force: true });
    } catch (error) {
      console.warn("[checkpoint] run cleanup failed:", error);
    }
    this.dropEmptyLegacyDir();
  }

  /** Runs with content, newest first. */
  list(): CheckpointRunInfo[] {
    return this.runs(runHasContent);
  }

  /** A conversation's runs a rewind emptied and an undo of it could put back. */
  rewoundRunIds(sessionId: string): string[] {
    return this.runs((manifest) => manifest.rewound !== undefined)
      .filter((run) => (run.sessionId ?? "") === sessionId)
      .map((run) => run.runId);
  }

  private runs(wanted: (manifest: CheckpointManifest) => boolean): CheckpointRunInfo[] {
    const names = this.runNames();
    const runs: CheckpointRunInfo[] = [];
    for (const name of names) {
      const manifest = this.read(name);
      if (manifest && wanted(manifest)) {
        runs.push({
          runId: manifest.runId,
          label: manifest.label,
          startedAt: manifest.startedAt,
          ...(manifest.sessionId ? { sessionId: manifest.sessionId } : {}),
          fileCount: manifest.files.length,
          ...(manifest.user ? { user: true as const } : {})
        });
      }
    }
    return runs.sort((a, b) => b.startedAt - a.startedAt);
  }

  /**
   * Keep each conversation's newest `maxRunsPerSession` runs, the agent's and
   * the user's own counted apart so saves and file operations never push out
   * the agent's checkpoints (unstamped legacy runs count as one shared
   * conversation), and at most `maxRunsTotal` overall
   * so many parallel chats cannot grow the store without bound. The overall
   * cap spares `protectedRunIds` and runs changed within {@link RUN_PRUNE_GRACE_MS}
   * (they may be another conversation's active run). Run dirs holding no
   * readable run with content are swept once idle that long.
   */
  prune(
    maxRunsPerSession: number,
    maxRunsTotal = maxRunsPerSession * 8,
    protectedRunIds: ReadonlySet<string> = new Set()
  ): void {
    const now = Date.now();
    const keptPerSession = new Map<string, number>();
    let keptTotal = 0;
    for (const run of this.runs(runIsKept)) {
      const key = `${run.sessionId ?? ""}:${run.user ? "user" : "agent"}`;
      const kept = keptPerSession.get(key) ?? 0;
      const inUse =
        protectedRunIds.has(run.runId) || this.idleMs(run.runId, now) < RUN_PRUNE_GRACE_MS;
      if (kept >= maxRunsPerSession || (keptTotal >= maxRunsTotal && !inUse)) {
        this.remove(run.runId);
        continue;
      }
      keptPerSession.set(key, kept + 1);
      keptTotal += 1;
    }
    this.sweepUnusableRuns(now, protectedRunIds);
  }

  private sweepUnusableRuns(now: number, protectedRunIds: ReadonlySet<string>): void {
    for (const name of this.runNames()) {
      if (!name.startsWith(RUN_DIR_PREFIX) || protectedRunIds.has(name)) continue;
      const manifest = this.read(name);
      if (manifest && runIsKept(manifest)) continue;
      if (this.idleMs(name, now) >= RUN_PRUNE_GRACE_MS) this.remove(name);
    }
  }

  /** Delete the stored pre-images of consumed/dropped entries. */
  removeSnapshots(runId: string, entries: readonly CheckpointFileEntry[]): void {
    const runDir = this.runDir(runId);
    for (const entry of entries) {
      try {
        if (entry.snapshot) rmSync(path.join(runDir, entry.snapshot), { force: true });
        if (entry.trash)
          rmSync(path.join(runDir, "trash", entry.trash), { recursive: true, force: true });
      } catch (error) {
        console.warn("[checkpoint] snapshot cleanup failed:", error);
      }
    }
  }
}

/** The checkpoint store of a project folder: its state dir, with the pre-move location read in place. */
export function checkpointStoreOf(root: string): CheckpointRunStore {
  return new CheckpointRunStore(
    projectStatePath(root, CHECKPOINT_STATE_ENTRY),
    path.join(root, ...LEGACY_CHECKPOINT_STORE_SEGMENTS),
    () => ensureProjectStateDir(root)
  );
}
