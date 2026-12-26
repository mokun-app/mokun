/**
 * Memory artifacts — SQLite persistence layer.
 *
 * Follows the same pattern as DocsIndexStore:
 * - Uses `node:sqlite` (DatabaseSync) for synchronous access
 * - WAL mode for better concurrency
 * - Foreign keys enforced
 * - Indexed queries for performance
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  CreateMemoryInput,
  MemoryCategory,
  MemoryFilters,
  MemoryRecord,
  MemorySearchQuery,
  StaleMemory,
  UpdateMemoryInput
} from "./types.js";
import { MEMORY_DB_SCHEMA_VERSION, initializeMemoryDatabase } from "./memory-store-db-init.js";
import { hardDeleteMemories } from "./memory-store-hard-delete.js";
import { listMemoryRecords } from "./memory-store-list.js";
import {
  purgeTombstoneRows,
  replacedBy,
  removeWithEarlierVersions,
  replacedChainIds
} from "./memory-store-history.js";
import { rescopeBySession } from "./memory-store-rescope.js";
import { searchMemories } from "./memory-store-search.js";
import { insertMemoryRecord, writeMemoryFields } from "./memory-store-write.js";
import {
  findPotentialDuplicates,
  listMemoriesByTags,
  listMemoriesMissingEmbeddings,
  listWorkspaceMemories
} from "./memory-store-lookups.js";
import { countMemories, countMemoriesByCategory, readStaleMemories } from "./memory-store-stats.js";
import { rowToRecord, type SqlRow } from "./memory-store-schema.js";
import { MemoryVectors } from "./memory-store-vectors.js";
import {
  readMemoryVacuumStats,
  reclaimMemoryDatabaseSpace,
  type MemoryVacuumOptions,
  type MemoryVacuumResult,
  type MemoryVacuumStats
} from "./memory-store-vacuum.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { SQLITE_BUSY_TIMEOUT_MS, openGuardedSqlite } from "../utils/sqlite-file.js";

export interface MemoryStoreOptions {
  /** Path to the SQLite database file. Default: ~/.mokun/memory.db */
  dbPath?: string | undefined;
}

export class MemoryStore {
  private readonly db: DatabaseSync;
  private readonly defaultDbPath: string;
  /** True when the bundled SQLite supports FTS5 and the index is ready. */
  private ftsAvailable = false;
  /** Embedding vectors: storage shape, cold load and parsed-vector cache. */
  private readonly vectors: MemoryVectors;

  constructor(options: MemoryStoreOptions = {}) {
    this.defaultDbPath = path.join(process.env.HOME ?? "", ".mokun", "memory.db");
    const dbPath = options.dbPath ?? this.defaultDbPath;
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = openGuardedSqlite(dbPath, {
      label: "memory",
      schemaVersion: MEMORY_DB_SCHEMA_VERSION,
      setup: (db) => {
        // A CLI process and the GUI server can open the same DB concurrently;
        // without a busy timeout a write collision surfaces as SQLITE_BUSY.
        db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
        this.initialize(db);
      }
    });
    this.vectors = new MemoryVectors(this.db);
  }

  // ------------------------------------------------------------------
  // CRUD Operations
  // ------------------------------------------------------------------

  /** Create a new memory record */
  create(input: CreateMemoryInput): MemoryRecord {
    return insertMemoryRecord(this.db, input);
  }

  /** Retrieve a single memory by ID */
  getById(id: string): MemoryRecord | undefined {
    const statement = this.db.prepare("SELECT * FROM memories WHERE id = ?");
    const result = statement.get(id) as SqlRow | undefined;

    if (!result) {
      return undefined;
    }

    return rowToRecord(result);
  }

  /** List memories matching filters (`memory-store-list.ts`). */
  list(filters: MemoryFilters): MemoryRecord[] {
    return listMemoryRecords(this.db, filters);
  }

  /** Tag-aware list — memories matching any of the specified tags */
  listByTags(workspaceHash: string, tags: string[], maxResults?: number): MemoryRecord[] {
    return listMemoriesByTags(this.db, workspaceHash, tags, maxResults);
  }

  search(searchQuery: MemorySearchQuery): MemoryRecord[] {
    return searchMemories(this.db, this.ftsAvailable, searchQuery);
  }

  /** Update an existing memory record */
  update(input: UpdateMemoryInput): MemoryRecord | undefined {
    const existing = this.getById(input.id);
    if (!existing) {
      return undefined;
    }

    if (!writeMemoryFields(this.db, input)) {
      return existing;
    }

    return this.getById(input.id);
  }

  /**
   * Soft-delete a memory (tombstone in place).
   *
   * Zeroes the record's confidence so it drops out of every retrieval path
   * (injection, search, semantic) while the row stays for audit until
   * {@link purgeTombstones}. This is the single tombstoning primitive — used
   * for user deletes, contradiction supersession, stale demotion, and
   * compaction retirement.
   */
  softDelete(id: string, reason?: string): boolean {
    return this.markSuperseded(id, null, reason ?? "deleted");
  }

  /**
   * Tombstone `oldId` in place (confidence → 0) and, when `newId` is given,
   * link it as the record that replaces it. Removes the stale embedding so
   * semantic retrieval can never resurface a superseded memory. Returns true
   * when a live record was tombstoned.
   */
  markSuperseded(oldId: string, newId: string | null, _reason?: string): boolean {
    const existing = this.getById(oldId);
    if (!existing || existing.state !== "live") {
      return false;
    }
    const now = Date.now();
    // Liveness is carried by `state`, not by zeroing confidence (a dual-meaning
    // field). A supersede link marks a replaced record; a record without one
    // is a removal. Confidence is preserved as a pure quality signal.
    if (newId) {
      this.db
        .prepare(
          "UPDATE memories SET state = 'superseded', supersedes = ?, deleted_at = ?, last_validated_at = ? WHERE id = ?"
        )
        .run(newId, now, now, oldId);
    } else {
      removeWithEarlierVersions(this.db, oldId, now);
    }
    this.db.prepare("DELETE FROM memory_embeddings WHERE memory_id = ?").run(oldId);
    this.vectors.invalidate();
    return true;
  }

  /**
   * Retire a near-copy of `leaderId`. A copy is the leader's own fact in other
   * words, not what the leader replaced: it is removed (and purged after the
   * audit window) while still naming the leader it was collapsed into.
   */
  retireCopy(id: string, leaderId: string): boolean {
    if (!this.markSuperseded(id, null)) return false;
    this.db.prepare("UPDATE memories SET supersedes = ? WHERE id = ?").run(leaderId, id);
    return true;
  }

  /** Hard delete — permanently remove a record and the earlier versions it replaced. */
  hardDelete(id: string): boolean {
    for (const earlier of replacedChainIds(this.db, id)) {
      hardDeleteMemories(this.db, "id = ?", earlier);
    }
    const deleted = hardDeleteMemories(this.db, "id = ?", id) > 0;
    if (deleted) this.vectors.invalidate();
    return deleted;
  }

  /** The records `id` replaced, newest replacement first (`memory-store-history.ts`). */
  replacedBy(id: string, limit: number): MemoryRecord[] {
    return replacedBy(this.db, id, limit);
  }

  /** Permanently remove every record of a workspace in any lifecycle state; returns the row count. */
  hardDeleteWorkspace(workspaceHash: string): number {
    const removed = hardDeleteMemories(this.db, "workspace_hash = ?", workspaceHash);
    if (removed > 0) this.vectors.invalidate();
    return removed;
  }

  // ------------------------------------------------------------------
  // Embedding vectors (semantic retrieval)
  // ------------------------------------------------------------------

  /** Store (or replace) the embedding vector for a memory. */
  storeEmbedding(memoryId: string, model: string, vector: number[]): void {
    this.vectors.store(memoryId, model, vector);
  }

  /** Load all embedding vectors for a model, scoped to workspaces (a cold load yields between pages). */
  loadEmbeddingsForWorkspaces(
    model: string,
    workspaceHashes: string[]
  ): Promise<Array<{ memoryId: string; vector: number[] }>> {
    return this.vectors.load(model, workspaceHashes);
  }

  /** List memories that have no embedding for the given model (for backfill). */
  listMemoriesMissingEmbeddings(
    model: string,
    workspaceHashes: string[],
    limit: number
  ): MemoryRecord[] {
    return listMemoriesMissingEmbeddings(this.db, model, workspaceHashes, limit);
  }

  // ------------------------------------------------------------------
  // Quality Pipeline Operations
  // ------------------------------------------------------------------

  /**
   * Find potentially duplicate records by topic similarity.
   * The LIKE pattern is escaped so topic labels with `%`/`_` (e.g.
   * "auth_module_location") match literally instead of widening the scan.
   */
  findPotentialDuplicates(
    workspaceHash: string,
    topic: string,
    excludeId?: string
  ): MemoryRecord[] {
    return findPotentialDuplicates(this.db, workspaceHash, topic, excludeId);
  }

  /**
   * Get all stale memories (older than maxAgeDays with confidence below minConfidence).
   * `age_days` needs the `unixepoch` modifier — `julianday(number)` alone treats
   * the millisecond timestamp as a raw Julian Day Number and yields garbage.
   */
  getStaleMemories(maxAgeDays: number, minConfidence: number): StaleMemory[] {
    return readStaleMemories(this.db, maxAgeDays, minConfidence);
  }

  /** Update last validated timestamp for a record */
  touchValidation(id: string): boolean {
    const statement = this.db.prepare("UPDATE memories SET last_validated_at = ? WHERE id = ?");
    const result = statement.run(Date.now(), id);
    return Number(result.changes) > 0;
  }

  /** Explicit timestamp variant — used by tests and backdating maintenance paths. */
  touchValidationAt(id: string, timestamp: number): boolean {
    const statement = this.db.prepare("UPDATE memories SET last_validated_at = ? WHERE id = ?");
    const result = statement.run(timestamp, id);
    return Number(result.changes) > 0;
  }

  /**
   * Batch variant of {@link touchValidation} — one UPDATE per pass, not per ID.
   */
  touchValidations(ids: string[]): void {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => "?").join(", ");
    this.db
      .prepare(
        `UPDATE memories SET last_validated_at = ? WHERE id IN (${placeholders}) AND state = 'live'`
      )
      .run(Date.now(), ...ids);
  }

  // ------------------------------------------------------------------
  // Aggregation / Statistics
  // ------------------------------------------------------------------

  /** Count memories by category for a workspace */
  countByCategory(workspaceHash: string): Record<MemoryCategory, number> {
    return countMemoriesByCategory(this.db, workspaceHash);
  }

  /** Get total memory count for a workspace */
  totalCount(workspaceHash?: string): number {
    return countMemories(this.db, workspaceHash);
  }

  /** Get all memories for a workspace, ordered by category then topic */
  getAllForWorkspace(workspaceHash: string): MemoryRecord[] {
    return listWorkspaceMemories(this.db, workspaceHash);
  }

  /** Move `fromHash` records to the workspace their session ran in (`memory-store-rescope.ts`). */
  rescopeBySession(
    fromHash: string,
    workspaceOfSession: (sessionId: string) => string | undefined
  ): { moved: number; remaining: number } {
    const result = rescopeBySession(this.db, fromHash, workspaceOfSession);
    if (result.moved > 0) this.vectors.invalidate();
    return result;
  }

  // ------------------------------------------------------------------
  // Maintenance
  // ------------------------------------------------------------------

  /**
   * Purge tombstones for good. With `olderThanDays` only what left the live
   * state before that goes, and a replaced record stays while its successor is
   * stored (`purgeTombstoneRows`); without it every row that is not live goes.
   */
  purgeTombstones(olderThanDays?: number): number {
    const cutoff =
      olderThanDays === undefined ? undefined : Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    const removed = purgeTombstoneRows(this.db, cutoff);
    this.vectors.invalidate();
    return removed;
  }

  /** Page/freelist snapshot for health checks and tests. */
  vacuumStats(): MemoryVacuumStats {
    return readMemoryVacuumStats(this.db);
  }

  /**
   * Reclaim free SQLite pages after deletes/purges. Prefers incremental vacuum;
   * falls back to a full VACUUM (with FTS rebuild) to enable incremental on
   * legacy databases. See {@link reclaimMemoryDatabaseSpace}.
   */
  reclaimSpace(options: Omit<MemoryVacuumOptions, "onFullVacuum"> = {}): MemoryVacuumResult {
    return reclaimMemoryDatabaseSpace(this.db, {
      ...options,
      onFullVacuum: () => this.rebuildFtsAfterVacuum()
    });
  }

  /** External-content FTS rowids can change after a full VACUUM — reindex. */
  private rebuildFtsAfterVacuum(): void {
    if (!this.ftsAvailable) return;
    try {
      this.db.exec("INSERT INTO memories_fts(memories_fts) VALUES('rebuild');");
    } catch (error) {
      console.error("[memory] FTS rebuild after VACUUM failed:", unknownErrorMessage(error));
      this.ftsAvailable = false;
    }
  }

  /** Close the database connection */
  close(): void {
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch (error) {
      // Shutdown must not fail because the WAL could not be truncated.
      noteSuppressedError("memory-store.close", error);
    }
    this.db.close();
  }

  // ------------------------------------------------------------------
  // Internal helpers
  // ------------------------------------------------------------------

  private initialize(db: DatabaseSync): void {
    const state: import("./memory-store-db-init.js").MemoryDbInitState = {
      ftsAvailable: this.ftsAvailable
    };
    initializeMemoryDatabase(db, state);
    this.ftsAvailable = state.ftsAvailable;
  }
}
