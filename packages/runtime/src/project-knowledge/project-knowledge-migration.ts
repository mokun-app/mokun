/**
 * Schema v4 → v5 of the project knowledge index, as a pure function of one
 * connection. It keeps every chunk id, so no file is re-extracted and no
 * vector is recomputed; only the storage shape changes (see
 * `project-knowledge-schema.ts`).
 *
 * Re-runnable at any point: the vector table is swapped in one transaction,
 * the text indexes are rebuilt from scratch until `schema_version` says 5
 * (written after their last batch), and the closing VACUUM is retried on its
 * own. A crash therefore costs repeated work, never
 * a half-converted index that looks finished.
 */

import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { displayPath } from "./project-knowledge-helpers.js";
import {
  createEmbeddingsTable,
  createTextIndexes,
  embeddingsTableSql,
  KNOWLEDGE_SCHEMA_VERSION,
  knowledgeSchemaCurrent,
  readKnowledgeSchemaVersion,
  tableExists,
  writeKnowledgeSchemaVersion
} from "./project-knowledge-schema.js";
import { withTransaction } from "./project-knowledge-storage.js";
import type { KnowledgeMigrationProgress } from "./project-knowledge-types.js";
import { encodeVector } from "../embeddings/vector-codec.js";
import { rowsOf } from "../utils/sqlite-file.js";

const EMBEDDINGS = "project_knowledge_embeddings";
const EMBEDDINGS_STAGING = "project_knowledge_embeddings_v5";
/**
 * Embedding rows converted per statement.
 * @provenance design
 */
const VECTOR_BATCH = 500;
/**
 * Text rows converted per statement.
 * @provenance design
 */
const TEXT_BATCH = 500;

export function migrateKnowledgeSchemaToV5(
  db: DatabaseSync,
  workspaceRoot: string,
  onProgress?: (progress: KnowledgeMigrationProgress) => void
): void {
  if (knowledgeSchemaCurrent(db)) return;
  if (readKnowledgeSchemaVersion(db) < KNOWLEDGE_SCHEMA_VERSION) {
    db.exec("DROP INDEX IF EXISTS idx_project_knowledge_chunks_path");
    removeChunksWithoutFile(db);
    convertEmbeddings(db, onProgress);
    removeEmbeddingsWithoutChunk(db);
    rebuildTextIndexes(db, workspaceRoot, onProgress);
  }
  compact(db, onProgress);
}

function removeChunksWithoutFile(db: DatabaseSync): void {
  db.exec(
    "DELETE FROM project_knowledge_chunks WHERE file_id NOT IN (SELECT id FROM project_knowledge_files)"
  );
}

function removeEmbeddingsWithoutChunk(db: DatabaseSync): void {
  db.exec(
    `DELETE FROM ${EMBEDDINGS} WHERE chunk_id NOT IN (SELECT id FROM project_knowledge_chunks)`
  );
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((entry) => entry.name === column);
}

/** A stored JSON vector as numbers; null when it is not a non-empty array of finite numbers. */
function parseStoredVector(json: unknown): number[] | null {
  if (typeof json !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    noteSuppressedError("knowledge-migration.vector-json", error, "best-effort");
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const finite = parsed.every(
    (value) => typeof value === "number" && Number.isFinite(Math.fround(value))
  );
  return finite ? (parsed as number[]) : null;
}

/**
 * JSON text → Float32 BLOB through a staging table swapped in at the end.
 * A row whose JSON does not parse is dropped: its chunk then has no vector
 * and the backfill embeds it again.
 */
function convertEmbeddings(
  db: DatabaseSync,
  onProgress?: (progress: KnowledgeMigrationProgress) => void
): void {
  if (!tableExists(db, EMBEDDINGS) || !hasColumn(db, EMBEDDINGS, "vector_json")) {
    // Converted already, or a crash between the swap's DROP and RENAME (one
    // transaction, so only a database that never ran this step lacks the table).
    if (!tableExists(db, EMBEDDINGS)) createEmbeddingsTable(db);
    db.exec(`DROP TABLE IF EXISTS ${EMBEDDINGS_STAGING}`);
    return;
  }
  db.exec(`DROP TABLE IF EXISTS ${EMBEDDINGS_STAGING}`);
  db.exec(embeddingsTableSql(EMBEDDINGS_STAGING));

  const total = Number(
    (db.prepare(`SELECT COUNT(*) AS n FROM ${EMBEDDINGS}`).get() as { n: number }).n
  );
  const select = db.prepare(
    `SELECT rowid AS rid, chunk_id, model, vector_json FROM ${EMBEDDINGS}
     WHERE rowid > ? ORDER BY rowid LIMIT ?`
  );
  const insert = db.prepare(
    `INSERT OR IGNORE INTO ${EMBEDDINGS_STAGING} (chunk_id, model, dimensions, vector)
     SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM project_knowledge_chunks WHERE id = ?)`
  );
  let after = 0;
  let done = 0;
  for (;;) {
    const rows = rowsOf<{
      rid: number;
      chunk_id: number;
      model: string;
      vector_json: unknown;
    }>(select, after, VECTOR_BATCH);
    if (rows.length === 0) break;
    withTransaction(db, () => {
      for (const row of rows) {
        const vector = parseStoredVector(row.vector_json);
        if (!vector) continue;
        insert.run(row.chunk_id, row.model, vector.length, encodeVector(vector), row.chunk_id);
      }
    });
    after = rows[rows.length - 1]!.rid;
    done += rows.length;
    onProgress?.({ step: "vectors", done, total });
  }
  withTransaction(db, () => {
    db.exec(`DROP TABLE ${EMBEDDINGS}`);
    db.exec(`ALTER TABLE ${EMBEDDINGS_STAGING} RENAME TO ${EMBEDDINGS}`);
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_project_knowledge_embeddings_model ON ${EMBEDDINGS}(model)`
    );
  });
}

/**
 * Word FTS and trigram from `project_knowledge_chunks`, rowid = chunk id. The
 * word index's path column is the display path sync writes, so results stay
 * what they were.
 */
function rebuildTextIndexes(
  db: DatabaseSync,
  workspaceRoot: string,
  onProgress?: (progress: KnowledgeMigrationProgress) => void
): void {
  withTransaction(db, () => {
    db.exec("DROP TABLE IF EXISTS project_knowledge_fts");
    db.exec("DROP TABLE IF EXISTS project_knowledge_trigram");
    createTextIndexes(db);
  });
  const total = Number(
    (db.prepare("SELECT COUNT(*) AS n FROM project_knowledge_chunks").get() as { n: number }).n
  );
  const select = db.prepare(
    "SELECT id, path, title, text FROM project_knowledge_chunks WHERE id > ? ORDER BY id LIMIT ?"
  );
  const insertWord = db.prepare(
    "INSERT INTO project_knowledge_fts (rowid, path, title, text) VALUES (?, ?, ?, ?)"
  );
  const insertTrigram = db.prepare(
    "INSERT INTO project_knowledge_trigram (rowid, title, text) VALUES (?, ?, ?)"
  );
  let after = 0;
  let done = 0;
  for (;;) {
    const rows = rowsOf<{
      id: number;
      path: string;
      title: string;
      text: string;
    }>(select, after, TEXT_BATCH);
    if (rows.length === 0) break;
    withTransaction(db, () => {
      for (const row of rows) {
        insertWord.run(row.id, displayPath(workspaceRoot, row.path), row.title, row.text);
        insertTrigram.run(row.id, row.title, row.text);
      }
    });
    after = rows[rows.length - 1]!.id;
    done += rows.length;
    onProgress?.({ step: "text", done, total });
  }
  writeKnowledgeSchemaVersion(db, KNOWLEDGE_SCHEMA_VERSION);
}

/**
 * Make the file shrink from now on and give back the pages the old tables
 * held. The data is already complete, so a failure here (no room for the
 * VACUUM's copy) leaves a usable index that tries again at the next open.
 */
function compact(
  db: DatabaseSync,
  onProgress?: (progress: KnowledgeMigrationProgress) => void
): void {
  onProgress?.({ step: "compact", done: 0, total: 1 });
  try {
    db.exec("PRAGMA auto_vacuum = INCREMENTAL;");
    db.exec("VACUUM;");
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch (error) {
    noteSuppressedError("knowledge-migration.compact", error, "best-effort");
  }
  onProgress?.({ step: "compact", done: 1, total: 1 });
}

const PLAIN_TABLES = [
  EMBEDDINGS_STAGING,
  EMBEDDINGS,
  "project_knowledge_chunks",
  "project_knowledge_files",
  "project_knowledge_meta"
];

/**
 * Last resort when the migration cannot finish: the index is derived from the
 * user's files, so an empty current-shape index that the next sync fills is
 * better than one that never opens.
 */
export function discardKnowledgeIndex(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = OFF;");
  try {
    // An FTS table owns its shadow tables; they go with it, never on their own.
    for (const table of ["project_knowledge_fts", "project_knowledge_trigram"]) {
      db.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    for (const table of PLAIN_TABLES) db.exec(`DROP TABLE IF EXISTS ${table}`);
    db.exec("PRAGMA auto_vacuum = INCREMENTAL;");
    db.exec("VACUUM;");
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}
