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
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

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
import {
  heldAtClause,
  purgeTombstoneRows,
  replacedBy,
  replacedChainIds,
  retireReplacedChain
} from "./memory-store-history.js";
import { rescopeBySession } from "./memory-store-rescope.js";
import { searchMemories } from "./memory-store-search.js";
import {
  generateMemoryId,
  normalizeMemoryTags,
  rowToRecord,
  type SqlRow
} from "./memory-store-schema.js";
import { escapeLikePattern } from "./like-pattern.js";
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
import { rowsOf } from "../utils/sqlite-file.js";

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
    const now = Date.now();
    const id = generateMemoryId();
    const confidence = input.confidence ?? (input.source === "user" ? 1.0 : 0.7);
    const source = input.source ?? "agent-tool";
    const createdAt =
      typeof input.createdAt === "number" && Number.isFinite(input.createdAt) && input.createdAt > 0
        ? Math.min(input.createdAt, now)
        : now;
    const validFrom =
      typeof input.validFrom === "number" &&
      Number.isFinite(input.validFrom) &&
      input.validFrom > 0 &&
      input.validFrom <= now
        ? input.validFrom
        : undefined;

    const statement = this.db.prepare(
      `INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence, source, last_validated_at, created_at, supersedes, tags, session_id_ref, state, valid_from, outside_content) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?)`
    );

    statement.run(
      id,
      input.workspaceHash,
      input.sessionId,
      input.category,
      input.topic,
      input.content,
      confidence,
      source,
      now,
      createdAt,
      input.supersedes ?? null,
      JSON.stringify(normalizeMemoryTags(input.tags ?? [])),
      input.sessionId,
      validFrom ?? null,
      input.fromOutsideContent === true ? 1 : 0
    );

    const record: MemoryRecord = {
      id,
      workspaceHash: input.workspaceHash,
      sessionId: input.sessionId,
      category: input.category,
      topic: input.topic,
      content: input.content,
      confidence,
      source,
      lastValidatedAt: now,
      createdAt,
      supersedes: input.supersedes,
      tags: normalizeMemoryTags(input.tags ?? []),
      sessionIdRef: input.sessionId,
      state: "live",
      deletedAt: undefined,
      ...(validFrom !== undefined ? { validFrom } : {}),
      ...(input.fromOutsideContent === true ? { fromOutsideContent: true } : {})
    };
    return record;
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

  /** List memories matching filters */
  list(filters: MemoryFilters): MemoryRecord[] {
    const conditions: string[] = [];
    const params: SQLInputValue[] = [];

    if (filters.workspaceHash) {
      conditions.push("workspace_hash = ?");
      params.push(filters.workspaceHash);
    }

    if (filters.category) {
      const categories = Array.isArray(filters.category) ? filters.category : [filters.category];
      const placeholders = categories.map(() => "?").join(", ");
      conditions.push(`category IN (${placeholders})`);
      params.push(...categories);
    }

    if (filters.topic) {
      conditions.push("topic = ?");
      params.push(filters.topic);
    }

    if (filters.source) {
      const sources = Array.isArray(filters.source) ? filters.source : [filters.source];
      const placeholders = sources.map(() => "?").join(", ");
      conditions.push(`source IN (${placeholders})`);
      params.push(...sources);
    }

    if (filters.minConfidence !== undefined) {
      conditions.push("confidence >= ?");
      params.push(filters.minConfidence);
    }

    let table = "live_memories";
    if (filters.asOf !== undefined) {
      const held = heldAtClause("", filters.asOf);
      table = "memories";
      conditions.push(held.sql);
      params.push(...held.params);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const limit = filters.maxResults ?? 50;
    params.push(limit);

    const query = `SELECT * FROM ${table} ${whereClause} ORDER BY created_at DESC LIMIT ?`;
    const rows = rowsOf<SqlRow>(this.db.prepare(query), ...params);

    return rows.map((r) => rowToRecord(r));
  }

  /** Tag-aware list — memories matching any of the specified tags */
  listByTags(workspaceHash: string, tags: string[], maxResults?: number): MemoryRecord[] {
    const usable = tags.filter((tag) => tag.trim().length > 0);
    if (usable.length === 0) return [];
    const limit = maxResults ?? 50;
    const placeholders = usable.map(() => "?").join(", ");

    // A row whose tags column is not valid JSON would make json_each throw for the whole query.
    const query = `SELECT m.* FROM live_memories m JOIN json_each(CASE WHEN json_valid(m.tags) THEN m.tags ELSE '[]' END) AS je ON je.value IN (${placeholders}) WHERE m.workspace_hash = ? GROUP BY m.id ORDER BY m.created_at DESC LIMIT ?`;

    const rows = rowsOf<SqlRow>(this.db.prepare(query), ...usable, workspaceHash, limit);
    return rows.map((r) => rowToRecord(r));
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

    const updates: string[] = [];
    const params: SQLInputValue[] = [];

    if (input.topic !== undefined) {
      updates.push("topic = ?");
      params.push(input.topic);
    }

    if (input.content !== undefined) {
      updates.push("content = ?");
      params.push(input.content);
    }

    if (input.confidence !== undefined) {
      updates.push("confidence = ?");
      params.push(input.confidence);
    }

    if (input.tags !== undefined) {
      updates.push("tags = ?");
      params.push(JSON.stringify(normalizeMemoryTags(input.tags)));
    }

    if (updates.length === 0) {
      return existing;
    }

    updates.push("last_validated_at = ?");
    params.push(Date.now());
    params.push(input.id);

    const sql = `UPDATE memories SET ${updates.join(", ")} WHERE id = ?`;
    this.db.prepare(sql).run(...params);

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
      this.db
        .prepare(
          "UPDATE memories SET state = 'deleted', deleted_at = ?, last_validated_at = ? WHERE id = ?"
        )
        .run(now, now, oldId);
      retireReplacedChain(this.db, oldId, now);
    }
    this.db.prepare("DELETE FROM memory_embeddings WHERE memory_id = ?").run(oldId);
    this.vectors.invalidate();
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
    if (workspaceHashes.length === 0) return [];
    const placeholders = workspaceHashes.map(() => "?").join(", ");
    const rows = rowsOf<SqlRow>(
      this.db.prepare(
        `SELECT m.* FROM live_memories m
         LEFT JOIN memory_embeddings e ON e.memory_id = m.id AND e.model = ?
         WHERE e.memory_id IS NULL AND m.workspace_hash IN (${placeholders})
         ORDER BY m.created_at DESC LIMIT ?`
      ),
      model,
      ...workspaceHashes,
      limit
    );
    return rows.map((r) => rowToRecord(r));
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
    const conditions = ["workspace_hash = ?", "topic LIKE ? ESCAPE '\\'"];
    const params: SQLInputValue[] = [workspaceHash, `%${escapeLikePattern(topic)}%`];

    if (excludeId) {
      conditions.push("id != ?");
      params.push(excludeId);
    }

    const query = `SELECT * FROM live_memories WHERE ${conditions.join(" AND ")} ORDER BY confidence DESC, created_at DESC`;
    const rows = rowsOf<SqlRow>(this.db.prepare(query), ...params);
    return rows.map((r) => rowToRecord(r));
  }

  /**
   * Get all stale memories (older than maxAgeDays with confidence below minConfidence).
   * `age_days` needs the `unixepoch` modifier — `julianday(number)` alone treats
   * the millisecond timestamp as a raw Julian Day Number and yields garbage.
   */
  getStaleMemories(maxAgeDays: number, minConfidence: number): StaleMemory[] {
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;

    const query = `SELECT id, topic, last_validated_at, confidence, (julianday('now') - julianday(created_at / 1000.0, 'unixepoch')) as age_days FROM live_memories WHERE last_validated_at < ? AND confidence < ? ORDER BY last_validated_at ASC`;

    const rows = this.db.prepare(query).all(cutoff, minConfidence) as Array<{
      id: string;
      topic: string;
      last_validated_at: number;
      confidence: number;
      age_days: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      topic: row.topic,
      lastValidatedAt: row.last_validated_at,
      confidence: row.confidence,
      ageDays: Math.round(row.age_days * 10) / 10
    }));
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
    const categories: MemoryCategory[] = [
      "project-structure",
      "decision",
      "convention",
      "fact",
      "context",
      "preference"
    ];
    const result: Record<string, number> = {};

    for (const category of categories) {
      // Match totalCount's live-record filter — tombstones (confidence zeroed
      // by soft delete) must not linger as category counts in the UI.
      const row = this.db
        .prepare(
          "SELECT COUNT(*) as count FROM live_memories WHERE workspace_hash = ? AND category = ?"
        )
        .get(workspaceHash, category) as { count: number };
      result[category] = row.count;
    }

    return result;
  }

  /** Get total memory count for a workspace */
  totalCount(workspaceHash?: string): number {
    const query = workspaceHash
      ? "SELECT COUNT(*) as count FROM live_memories WHERE workspace_hash = ?"
      : "SELECT COUNT(*) as count FROM live_memories";

    const row = workspaceHash
      ? (this.db.prepare(query).get(workspaceHash) as { count: number })
      : (this.db.prepare(query).get() as { count: number });

    return row.count;
  }

  /** Get all memories for a workspace, ordered by category then topic */
  getAllForWorkspace(workspaceHash: string): MemoryRecord[] {
    const query = `SELECT * FROM live_memories WHERE workspace_hash = ? ORDER BY category ASC, topic ASC`;
    const rows = rowsOf<SqlRow>(this.db.prepare(query), workspaceHash);
    return rows.map((r) => rowToRecord(r));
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
