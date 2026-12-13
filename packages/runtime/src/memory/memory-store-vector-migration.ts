import type { DatabaseSync, StatementSync } from "node:sqlite";

import { encodeVector } from "../embeddings/vector-codec.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import {
  MEMORY_EMBEDDINGS_MODEL_INDEX,
  MEMORY_EMBEDDINGS_TABLE_BODY
} from "./memory-store-schema.js";

const STAGING_TABLE = "memory_embeddings_migration";
/**
 * Rows per statement: ~2 ms of SELECT + JSON.parse at 768 dimensions.
 * @provenance design
 */
const PAGE_ROWS = 32;
/**
 * Longest stretch the conversion holds the event loop.
 * @provenance design
 */
const MIGRATION_SLICE_MS = 10;

type LegacyRow = {
  row_id: number;
  memory_id: string;
  model: string;
  vector_json: string;
};

/** True for a `memory_embeddings` table that still stores JSON text in `vector_json`. */
export function memoryEmbeddingsNeedMigration(db: DatabaseSync): boolean {
  const columns = new Set(
    (db.prepare("PRAGMA table_info(memory_embeddings)").all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  return columns.has("vector_json") && !columns.has("vector");
}

/** Remove the staging table a crashed conversion left beside an already converted table. */
export function dropStaleEmbeddingStaging(db: DatabaseSync): void {
  if (!memoryEmbeddingsNeedMigration(db)) db.exec(`DROP TABLE IF EXISTS ${STAGING_TABLE};`);
}

/**
 * Convert the JSON vectors to Float32 BLOBs without holding the event loop:
 * rows are staged into a new-shape table in time slices (one transaction per
 * slice), then one transaction catches up with what changed meanwhile and
 * swaps the staging table in. Until the swap the old table is untouched, so
 * a crash leaves it intact and the next open restarts the staging. Rows whose
 * JSON does not parse are dropped (the embedding backfill finds those
 * memories again); if the conversion fails twice the vectors are discarded
 * the same way, never left in a shape the store cannot read. Resolves once
 * the table is in the current shape, or early when `signal` aborts.
 */
export async function migrateMemoryEmbeddings(
  db: DatabaseSync,
  signal: AbortSignal,
  slice: CooperativeSlice = new CooperativeSlice(MIGRATION_SLICE_MS)
): Promise<void> {
  let failure: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await stageAndSwap(db, signal, slice);
      return;
    } catch (error) {
      if (signal.aborted) return;
      failure = error;
      noteSuppressedError("memory-store-vector-migration.attempt", error);
    }
  }
  console.error(
    "[memory] vector migration failed, vectors will be embedded again:",
    unknownErrorMessage(failure)
  );
  inImmediateTransaction(db, () => {
    db.exec(`DROP TABLE IF EXISTS ${STAGING_TABLE};`);
    if (!memoryEmbeddingsNeedMigration(db)) return;
    db.exec("DROP TABLE memory_embeddings;");
    db.exec(`CREATE TABLE memory_embeddings ${MEMORY_EMBEDDINGS_TABLE_BODY};`);
    db.exec(`${MEMORY_EMBEDDINGS_MODEL_INDEX};`);
  });
}

async function stageAndSwap(
  db: DatabaseSync,
  signal: AbortSignal,
  slice: CooperativeSlice
): Promise<void> {
  inImmediateTransaction(db, () => {
    db.exec(`DROP TABLE IF EXISTS ${STAGING_TABLE};`);
    db.exec(`CREATE TABLE ${STAGING_TABLE} ${MEMORY_EMBEDDINGS_TABLE_BODY};`);
  });
  const read = db.prepare(
    `SELECT rowid AS row_id, memory_id, model, vector_json FROM memory_embeddings
     WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE_ROWS}`
  );
  const write = stagingInsert(db);
  let after = 0;
  for (let done = false; !done; ) {
    if (signal.aborted) return;
    inImmediateTransaction(db, () => {
      for (;;) {
        const rows = read.all(after) as LegacyRow[];
        for (const row of rows) stageRow(write, row);
        if (rows.length < PAGE_ROWS) {
          done = true;
          return;
        }
        after = rows[rows.length - 1]!.row_id;
        if (slice.expired(STEPS_PER_CLOCK_READ)) return;
      }
    });
    if (!done) await slice.yield();
  }
  if (signal.aborted) return;
  inImmediateTransaction(db, () => swapInStaging(db, after, write));
}

/**
 * Under the write lock: take over rows written since the staging read them
 * (past `after`, or never staged), drop vectors whose memory is gone or not
 * live (their embeddings are removed with the memory anyway), and replace the
 * old table. A peer process that finished first leaves nothing to swap.
 */
function swapInStaging(db: DatabaseSync, after: number, write: StatementSync): void {
  if (!memoryEmbeddingsNeedMigration(db)) {
    db.exec(`DROP TABLE IF EXISTS ${STAGING_TABLE};`);
    return;
  }
  const late = db
    .prepare(
      `SELECT rowid AS row_id, memory_id, model, vector_json FROM memory_embeddings
       WHERE rowid > ? OR memory_id NOT IN (SELECT memory_id FROM ${STAGING_TABLE})`
    )
    .all(after) as LegacyRow[];
  for (const row of late) stageRow(write, row);
  db.exec(
    `DELETE FROM ${STAGING_TABLE} WHERE memory_id NOT IN (SELECT id FROM memories WHERE state = 'live');`
  );
  db.exec("DROP TABLE memory_embeddings;");
  db.exec(`ALTER TABLE ${STAGING_TABLE} RENAME TO memory_embeddings;`);
  db.exec(`${MEMORY_EMBEDDINGS_MODEL_INDEX};`);
}

function stagingInsert(db: DatabaseSync): StatementSync {
  return db.prepare(
    `INSERT OR REPLACE INTO ${STAGING_TABLE} (memory_id, model, dimensions, vector)
     VALUES (?, ?, ?, ?)`
  );
}

function stageRow(write: StatementSync, row: LegacyRow): void {
  const vector = parseJsonVector(row.vector_json);
  if (vector) write.run(row.memory_id, row.model, vector.length, encodeVector(vector));
}

/** The numbers of a JSON array, or null for anything else (unparsable, empty, non-numeric). */
function parseJsonVector(json: string): number[] | null {
  try {
    const vector: unknown = JSON.parse(json);
    if (!Array.isArray(vector) || vector.length === 0) return null;
    return vector.every((value) => typeof value === "number") ? vector : null;
  } catch (error) {
    noteSuppressedError("memory-store-vector-migration.parse", error);
    return null;
  }
}

function inImmediateTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN IMMEDIATE;");
  try {
    fn();
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch (rollbackError) {
      noteSuppressedError("memory-store-vector-migration.rollback", rollbackError, "probe");
    }
    throw error;
  }
}
