import type { DatabaseSync } from "node:sqlite";

import { embedsChunksOf } from "./project-knowledge-helpers.js";
import { withTransaction } from "./project-knowledge-storage.js";
import type { ProjectKnowledgeSourceKind } from "./project-knowledge-types.js";

/**
 * Storage shape of the index, stored in meta `schema_version`. It is not the
 * chunk-shape fingerprint (`INDEX_VERSION`): a storage change must not make
 * every file re-extract and re-embed.
 *
 * 5: vectors are Float32 BLOBs; word FTS and trigram are contentless (rowid =
 * chunk id, the text lives once, in `project_knowledge_chunks`); the file
 * shrinks through incremental vacuum.
 * @provenance contract
 */
export const KNOWLEDGE_SCHEMA_VERSION = 5;

/** `needs-migration`: a database written before this schema; see `project-knowledge-migration.ts`. */
export type KnowledgeSchemaState = "ready" | "needs-migration";

const AUTO_VACUUM_INCREMENTAL = 2;

export function embeddingsTableSql(table: string): string {
  return `
    CREATE TABLE IF NOT EXISTS ${table} (
      chunk_id INTEGER NOT NULL,
      model TEXT NOT NULL,
      dimensions INTEGER NOT NULL,
      vector BLOB NOT NULL,
      PRIMARY KEY(chunk_id, model),
      FOREIGN KEY(chunk_id) REFERENCES project_knowledge_chunks(id) ON DELETE CASCADE
    );`;
}

/**
 * Word lane (bm25 over path / title / text) and trigram lane (infix and
 * compound matches word tokenization cannot find). `detail=none` keeps the
 * trigram index small, at the price of phrase queries: search asks for the
 * AND of a term's trigrams and verifies the substring itself.
 *
 * A chunk's text rows go with it through a trigger, never through a separate
 * DELETE: a `contentless_delete` delete leaves the connection's
 * `last_insert_rowid` at an internal tombstone rowid above 2^53, and
 * `node:sqlite` then throws on every later `run()` that inserts no row. SQLite
 * restores `last_insert_rowid` when a trigger ends, and foreign-key cascades
 * from the files table fire it too.
 */
export function createTextIndexes(db: DatabaseSync): void {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS project_knowledge_fts USING fts5(
      path, title, text,
      content = '', contentless_delete = 1,
      tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS project_knowledge_trigram USING fts5(
      title, text,
      content = '', contentless_delete = 1, detail = none,
      tokenize = 'trigram'
    );
    CREATE TRIGGER IF NOT EXISTS project_knowledge_chunks_text_delete
    AFTER DELETE ON project_knowledge_chunks BEGIN
      DELETE FROM project_knowledge_fts WHERE rowid = old.id;
      DELETE FROM project_knowledge_trigram WHERE rowid = old.id;
    END;
  `);
}

export function createEmbeddingsTable(db: DatabaseSync): void {
  db.exec(embeddingsTableSql("project_knowledge_embeddings"));
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_project_knowledge_embeddings_model ON project_knowledge_embeddings(model)"
  );
}

export function tableExists(db: DatabaseSync, name: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  );
}

export function readKnowledgeSchemaVersion(db: DatabaseSync): number {
  if (!tableExists(db, "project_knowledge_meta")) return 0;
  const row = db
    .prepare("SELECT value FROM project_knowledge_meta WHERE key = 'schema_version'")
    .get() as { value: string } | undefined;
  return Number(row?.value) || 0;
}

export function writeKnowledgeSchemaVersion(db: DatabaseSync, version: number): void {
  db.prepare(
    `INSERT INTO project_knowledge_meta (key, value) VALUES ('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(version));
}

const PAUSED_META_KEY = "indexing_paused";

/** Indexing paused by the user; kept beside the index it governs, so it outlives a restart. */
export function readKnowledgePaused(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT value FROM project_knowledge_meta WHERE key = ?")
    .get(PAUSED_META_KEY) as { value: string } | undefined;
  return row?.value === "1";
}

export function writeKnowledgePaused(db: DatabaseSync, paused: boolean): void {
  db.prepare(
    `INSERT INTO project_knowledge_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(PAUSED_META_KEY, paused ? "1" : "0");
}

/** Schema version 5 and the file already shrinks through incremental vacuum. */
export function knowledgeSchemaCurrent(db: DatabaseSync): boolean {
  const { auto_vacuum: autoVacuum } = db.prepare("PRAGMA auto_vacuum").get() as {
    auto_vacuum: number;
  };
  return (
    readKnowledgeSchemaVersion(db) === KNOWLEDGE_SCHEMA_VERSION &&
    autoVacuum === AUTO_VACUUM_INCREMENTAL
  );
}

/**
 * Open or create the index tables. A new database is created in the current
 * shape; an older one keeps its tables and is reported `needs-migration` —
 * the caller migrates before any read or write of vectors or text.
 */
export function initializeProjectKnowledgeSchema(db: DatabaseSync): KnowledgeSchemaState {
  const fresh = !db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name GLOB 'project_knowledge_*'")
    .get();
  // Only effective before the first table exists (or after a VACUUM).
  if (fresh) db.exec(`PRAGMA auto_vacuum = ${AUTO_VACUUM_INCREMENTAL};`);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS project_knowledge_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_knowledge_files (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      source_kind TEXT NOT NULL CHECK(source_kind IN ('document', 'read-only', 'code')),
      size_bytes INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      content_hash TEXT NOT NULL,
      indexed_at INTEGER NOT NULL,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS project_knowledge_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_id TEXT NOT NULL,
      path TEXT NOT NULL,
      title TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      token_estimate INTEGER NOT NULL,
      indexed_at INTEGER NOT NULL,
      FOREIGN KEY(file_id) REFERENCES project_knowledge_files(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_project_knowledge_files_path ON project_knowledge_files(path);
    CREATE INDEX IF NOT EXISTS idx_project_knowledge_chunks_file ON project_knowledge_chunks(file_id);
  `);
  migrateSourceKindConstraint(db);
  migrateChunkAddressColumns(db);

  if (fresh) writeKnowledgeSchemaVersion(db, KNOWLEDGE_SCHEMA_VERSION);
  else if (!knowledgeSchemaCurrent(db)) return "needs-migration";
  createEmbeddingsTable(db);
  createTextIndexes(db);
  return "ready";
}

/**
 * `ref` (document address), `kind` (`chunk` | `card`) and `embeds` (the chunk
 * gets a vector, `embedsChunksOf`) on chunks — additive ALTERs.
 */
function migrateChunkAddressColumns(db: DatabaseSync): void {
  const columns = new Set(
    (
      db.prepare("PRAGMA table_info(project_knowledge_chunks)").all() as Array<{ name: string }>
    ).map((column) => column.name)
  );
  if (!columns.has("ref")) db.exec("ALTER TABLE project_knowledge_chunks ADD COLUMN ref TEXT");
  if (!columns.has("kind")) {
    db.exec("ALTER TABLE project_knowledge_chunks ADD COLUMN kind TEXT NOT NULL DEFAULT 'chunk'");
  }
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_project_knowledge_chunks_kind ON project_knowledge_chunks(kind)"
  );
  if (!columns.has("embeds")) {
    db.exec("ALTER TABLE project_knowledge_chunks ADD COLUMN embeds INTEGER NOT NULL DEFAULT 1");
    settleEmbedsOfIndexedFiles(db);
  }
}

/**
 * The rows written before `embeds` existed: mark the chunks of source files and
 * drop the vectors they had, once, instead of re-reading every file.
 */
function settleEmbedsOfIndexedFiles(db: DatabaseSync): void {
  const files = db
    .prepare("SELECT id, path, source_kind FROM project_knowledge_files")
    .all() as Array<{ id: string; path: string; source_kind: ProjectKnowledgeSourceKind }>;
  const unmark = db.prepare("UPDATE project_knowledge_chunks SET embeds = 0 WHERE file_id = ?");
  withTransaction(db, () => {
    for (const file of files) {
      if (!embedsChunksOf(file.path, file.source_kind)) unmark.run(file.id);
    }
  });
  const hasEmbeddings = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_knowledge_embeddings'"
    )
    .get();
  if (hasEmbeddings) {
    db.exec(`DELETE FROM project_knowledge_embeddings
             WHERE chunk_id IN (SELECT id FROM project_knowledge_chunks WHERE embeds = 0)`);
  }
}

/**
 * Widen `project_knowledge_files.source_kind` to accept 'code'.
 *
 * `node:sqlite` cannot alter a CHECK constraint, so an existing database keeps
 * the old two-value constraint and every code-file insert would fail. This is
 * the table-rebuild dance from AGENTS.md: create with the new schema, copy,
 * drop, rename, recreate indexes. `project_knowledge_chunks` references files
 * by id and is repopulated on the next sync, so no FTS rowid rebuild is needed
 * here — the copy preserves ids.
 */
function migrateSourceKindConstraint(db: DatabaseSync): void {
  const schema = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'project_knowledge_files'"
    )
    .get() as { sql?: string } | undefined;
  if (!schema?.sql || schema.sql.includes("'code'")) return;

  db.exec("PRAGMA foreign_keys = OFF;");
  try {
    db.exec("BEGIN");
    db.exec(`
      CREATE TABLE project_knowledge_files_migration (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK(source_kind IN ('document', 'read-only', 'code')),
        size_bytes INTEGER NOT NULL,
        mtime_ms REAL NOT NULL,
        content_hash TEXT NOT NULL,
        indexed_at INTEGER NOT NULL,
        error TEXT
      );
      INSERT INTO project_knowledge_files_migration
        SELECT id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error
        FROM project_knowledge_files;
      DROP TABLE project_knowledge_files;
      ALTER TABLE project_knowledge_files_migration RENAME TO project_knowledge_files;
      CREATE INDEX IF NOT EXISTS idx_project_knowledge_files_path ON project_knowledge_files(path);
    `);
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}
