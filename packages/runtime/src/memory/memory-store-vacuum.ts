/**
 * SQLite space reclamation for the memory database.
 *
 * Best practice for a local WAL-backed app (SQLite docs / production hardening):
 * - Set `auto_vacuum=INCREMENTAL` before the first table is created.
 * - Reclaim with `PRAGMA incremental_vacuum(N)` when freelist pages accumulate —
 *   bounded lock time, no full rewrite.
 * - Use a full `VACUUM` only to activate incremental on legacy DBs (or force
 *   defrag). Full VACUUM can renumber implicit rowids, so the caller must
 *   rebuild external-content FTS afterward.
 * - Always follow with `PRAGMA wal_checkpoint(TRUNCATE)` so reclaimed bytes
 *   are not left sitting in the WAL.
 */

import type { DatabaseSync } from "node:sqlite";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

/** 0 = none, 1 = full, 2 = incremental (SQLite pragma values). */
export type MemoryAutoVacuumMode = 0 | 1 | 2;

export type MemoryVacuumMode = "skipped" | "incremental" | "full";

export interface MemoryVacuumStats {
  pageCount: number;
  freelistCount: number;
  pageSize: number;
  autoVacuum: MemoryAutoVacuumMode;
  freeBytes: number;
  totalBytes: number;
  freeRatio: number;
}

export interface MemoryVacuumResult {
  mode: MemoryVacuumMode;
  before: MemoryVacuumStats;
  after: MemoryVacuumStats;
  reason: string;
}

export interface MemoryVacuumOptions {
  /** Reclaim even when freelist is below the usual threshold. */
  force?: boolean;
  /**
   * Free-page ratio that triggers reclaim when freelist is also above
   * {@link minFreelistPages}. Default 0.2 (industry ~15–25% band).
   */
  freeRatioThreshold?: number;
  /** Absolute freelist floor before reclaim is worth doing. Default 32 pages. */
  minFreelistPages?: number;
  /**
   * Called after a full `VACUUM` so the caller can rebuild external-content
   * FTS (rowids may have changed).
   */
  onFullVacuum?: () => void;
}

const DEFAULT_FREE_RATIO_THRESHOLD = 0.2;
const DEFAULT_MIN_FREELIST_PAGES = 32;
const DEFAULT_INCREMENTAL_PAGES = 1000; // @provenance cap bounds the pages one incremental pass frees (lock time)

function pragmaNumber(db: DatabaseSync, pragma: string): number {
  const row = db.prepare(`PRAGMA ${pragma}`).get() as Record<string, number> | undefined;
  if (!row) return 0;
  const value = Object.values(row)[0];
  return typeof value === "number" ? value : Number(value) || 0;
}

/** Snapshot of page/freelist state used to decide and report reclaim. */
export function readMemoryVacuumStats(db: DatabaseSync): MemoryVacuumStats {
  const pageCount = pragmaNumber(db, "page_count");
  const freelistCount = pragmaNumber(db, "freelist_count");
  const pageSize = pragmaNumber(db, "page_size") || 4096;
  const autoVacuum = pragmaNumber(db, "auto_vacuum") as MemoryAutoVacuumMode;
  const freeBytes = freelistCount * pageSize;
  const totalBytes = pageCount * pageSize;
  return {
    pageCount,
    freelistCount,
    pageSize,
    autoVacuum,
    freeBytes,
    totalBytes,
    freeRatio: pageCount > 0 ? freelistCount / pageCount : 0
  };
}

/**
 * Request incremental auto-vacuum. Must run before the first CREATE TABLE on
 * a fresh file; on populated DBs the mode only activates after a later VACUUM.
 */
export function configureMemoryAutoVacuum(db: DatabaseSync): void {
  db.exec("PRAGMA auto_vacuum = INCREMENTAL;");
}

function checkpointWal(db: DatabaseSync): void {
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch (error) {
    // Best-effort — main-file reclaim still happened.
    noteSuppressedError("memory-store-vacuum.checkpointWal", error);
  }
}

function shouldReclaim(
  stats: MemoryVacuumStats,
  options: Required<Pick<MemoryVacuumOptions, "force" | "freeRatioThreshold" | "minFreelistPages">>
): { ok: boolean; reason: string } {
  if (options.force) {
    return stats.freelistCount > 0
      ? { ok: true, reason: "forced" }
      : { ok: false, reason: "forced but freelist empty" };
  }
  if (stats.freelistCount < options.minFreelistPages) {
    return {
      ok: false,
      reason: `freelist ${stats.freelistCount} < ${options.minFreelistPages} pages`
    };
  }
  if (stats.freeRatio < options.freeRatioThreshold) {
    return {
      ok: false,
      reason: `free ratio ${(stats.freeRatio * 100).toFixed(1)}% < ${(options.freeRatioThreshold * 100).toFixed(0)}%`
    };
  }
  return { ok: true, reason: "freelist above threshold" };
}

/**
 * Reclaim free pages when the freelist is material. Prefers incremental vacuum;
 * falls back to one full VACUUM to enable incremental on legacy databases.
 */
export function reclaimMemoryDatabaseSpace(
  db: DatabaseSync,
  options: MemoryVacuumOptions = {}
): MemoryVacuumResult {
  const freeRatioThreshold = options.freeRatioThreshold ?? DEFAULT_FREE_RATIO_THRESHOLD;
  const minFreelistPages = options.minFreelistPages ?? DEFAULT_MIN_FREELIST_PAGES;
  const force = options.force ?? false;

  const before = readMemoryVacuumStats(db);
  const gate = shouldReclaim(before, { force, freeRatioThreshold, minFreelistPages });
  if (!gate.ok) {
    return { mode: "skipped", before, after: before, reason: gate.reason };
  }

  try {
    if (before.autoVacuum === 2) {
      db.exec(`PRAGMA incremental_vacuum(${DEFAULT_INCREMENTAL_PAGES});`);
      checkpointWal(db);
      const after = readMemoryVacuumStats(db);
      return {
        mode: "incremental",
        before,
        after,
        reason: gate.reason
      };
    }

    // Legacy auto_vacuum=NONE (or FULL): enable incremental, then VACUUM once
    // so the pointer-map layout is written. Caller rebuilds FTS via onFullVacuum.
    configureMemoryAutoVacuum(db);
    db.exec("VACUUM;");
    options.onFullVacuum?.();
    checkpointWal(db);
    const after = readMemoryVacuumStats(db);
    return {
      mode: "full",
      before,
      after,
      reason: `${gate.reason}; enabled incremental via VACUUM`
    };
  } catch (error) {
    const message = unknownErrorMessage(error);
    console.error("[memory] vacuum failed:", message);
    return {
      mode: "skipped",
      before,
      after: readMemoryVacuumStats(db),
      reason: `error: ${message}`
    };
  }
}
